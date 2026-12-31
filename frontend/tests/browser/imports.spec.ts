import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const owner = 'http://127.0.0.1:32110';
const id = '38695486-0955-4cc1-b402-9b29b53f4ab3';
const job = '44a9492c-d668-466f-a4f6-548919cdfb9d';
const fixture = {
  name: 'private-marker.mp4',
  mimeType: 'video/mp4',
  buffer: Buffer.from('0000ftypisom0000'),
};
const inventory = { part_bytes: 8, max_bytes: 128, available_bytes: 96 };
const pending = {
  id,
  size: 16,
  status: 'uploading',
  received: 1,
  result: null,
  audio: null,
  fps: null,
  error: null,
};
const ready = {
  ...pending,
  status: 'ready',
  received: 2,
  audio: false,
  fps: 24,
  result: {
    size: 16,
    width: 320,
    height: 180,
    duration: 9,
    sha256: 'b'.repeat(64),
  },
};

async function login(page: Page) {
  await page.goto(owner + '/login');
  const field = page.getByLabel('访问口令', { exact: true });
  await field.fill(process.env.FRAMEFETCH_TEST_KEY!);
  // The server-rendered tabs precede the workbench's session check.
  const session = page.waitForResponse(
    (response) =>
      response.url() === owner + '/api/session' &&
      response.request().method() === 'GET',
  );
  await field.press('Enter');
  await expect(page).toHaveURL(owner + '/workspace');
  expect((await session).status()).toBe(204);
}

test('未开启时不加载导入，个人入口拒绝匿名和跨站请求', async ({
  page,
  request,
}) => {
  await page.goto('/workspace?tab=import');
  await expect(page.getByRole('tab', { name: '新建下载' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('tab', { name: '导入视频' })).toHaveCount(0);
  expect((await request.get('/api/imports')).status()).toBe(404);
  expect(
    (await request.get(owner + '/api/imports/' + id + '/file')).status(),
  ).toBe(401);
  await login(page);
  const client = page.context().request;
  expect(
    (
      await client.post(owner + '/api/imports', {
        headers: { Origin: 'https://invalid.example' },
        data: {},
      })
    ).status(),
  ).toBe(403);
  expect(
    (await client.get(owner + '/api/imports/' + id + '/extra')).status(),
  ).toBe(404);
  expect(
    (
      await client.put(owner + '/api/imports/' + id + '/parts/1', {
        headers: { Origin: owner },
        data: {},
      })
    ).status(),
  ).toBe(415);
});

test('选错文件、取消选择和切换素材不会提交或复用同意', async ({ page }) => {
  const methods: string[] = [];
  await page.route('**/api/imports**', async (route) => {
    methods.push(route.request().method());
    await route.fulfill({ json: { ...inventory, items: [] } });
  });
  await login(page);
  await page.getByRole('tab', { name: '导入视频' }).click();
  await expect(page.getByRole('button', { name: '选择 MP4' })).toBeEnabled();
  const input = page.getByLabel('选择本地 MP4');
  await input.setInputFiles({ ...fixture, buffer: Buffer.from('PK archive') });
  await expect(page.getByText(/请选择一份 MP4/)).toBeVisible();
  await input.setInputFiles({ ...fixture, buffer: Buffer.alloc(129) });
  await expect(page.getByText(/超过单次/)).toBeVisible();
  await input.setInputFiles(fixture);
  const confirm = page.getByRole('button', { name: '确认导入' });
  await expect(confirm).toBeDisabled();
  await page.getByRole('checkbox').check();
  await expect(confirm).toBeEnabled();
  await input.setInputFiles({ ...fixture, name: 'replacement.mp4' });
  await expect(page.getByText('replacement.mp4')).toBeVisible();
  await expect(confirm).toBeDisabled();
  await page.getByRole('button', { name: '取消选择' }).click();
  await expect(page.locator('video')).toHaveCount(0);
  expect(methods).toEqual(['GET']);
});

test('从失败回执进入并续传原文件，回到下载仍保留失败', async ({ page }) => {
  const writes: string[] = [];
  let done = false;
  let lookups = 0;
  await page.route('**/api/downloads/' + job, async (route) => {
    lookups++;
    await route.fulfill({
      json: {
        id: job,
        status: 'failed',
        retries: 1,
        failures: [
          { stage: 'resolve', reason: 'transient' },
          { stage: 'resolve', reason: 'challenge' },
        ],
        error: 'challenge',
        delivery: null,
        fps: null,
        result: null,
      },
    });
  });
  await page.route('**/api/imports**', async (route) => {
    const request = route.request();
    const method = request.method();
    const path = new URL(request.url()).pathname;
    if (method === 'GET')
      return route.fulfill({
        json: { ...inventory, items: [done ? ready : pending] },
      });
    writes.push(method + ' ' + path);
    expect(request.headers().authorization).toBeUndefined();
    if (method === 'POST') {
      const data = request.postDataJSON();
      expect(Object.keys(data).sort()).toEqual([
        'confirmed',
        'id',
        'parts',
        'size',
      ]);
      expect(data.confirmed).toBe(true);
      expect(data.parts).toEqual(
        [0, 8].map((i) =>
          createHash('sha256')
            .update(fixture.buffer.subarray(i, i + 8))
            .digest('hex'),
        ),
      );
      return route.fulfill({ json: pending });
    }
    expect(request.postDataBuffer()).toEqual(fixture.buffer.subarray(8));
    done = true;
    return route.fulfill({
      json: { ...pending, status: 'queued', received: 2 },
    });
  });
  await page.setViewportSize({ width: 320, height: 840 });
  await login(page);
  await page.getByRole('tab', { name: '查询任务' }).click();
  const input = page.getByRole('textbox', { name: '任务编号' });
  await input.fill(job);
  await input.press('Enter');
  await expect(page.getByText('首次失败 · 解析 · 临时请求异常')).toBeVisible();
  await expect(page.getByText(/平台要求验证/)).toBeVisible();
  await page.getByRole('link', { name: '导入已有 MP4' }).click();
  await expect(page.getByText(/24 小时内续传/)).toBeVisible();
  await page.getByLabel('选择本地 MP4').setInputFiles(fixture);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: '确认导入' }).click();
  await expect(page.getByText(/本人提供 · MP4/)).toBeVisible();
  await expect(page.getByText(/24 fps · 无音轨/)).toBeVisible();
  // Cards clip overflowing children even when the document fits the viewport.
  const row = page.getByRole('listitem').filter({ hasText: '本人提供' });
  expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await row.scrollIntoViewIfNeeded();
  for (const name of ['领取 MP4', '删除素材'])
    await expect(row.getByRole('button', { name })).toBeInViewport({
      ratio: 0.995,
    });
  expect(writes).toEqual([
    'POST /api/imports',
    'PUT /api/imports/' + id + '/parts/1',
  ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  expect(page.url()).toBe(owner + '/workspace?tab=import');
  await page.getByRole('tab', { name: '查询任务' }).click();
  await expect(page.getByText(/平台要求验证/)).toBeVisible();
  expect(lookups).toBe(1);
});

test('明确保护时不引导导入，重试成功时优先领取原成品', async ({ page }) => {
  await page.route('**/api/downloads/*', async (route) => {
    const completed = route.request().url().endsWith(id);
    const reason = completed ? 'transient' : 'content_protected';
    await route.fulfill({
      json: {
        id: completed ? id : job,
        status: completed ? 'completed' : 'failed',
        retries: completed ? 1 : 0,
        failures: [{ stage: 'resolve', reason }],
        error: completed ? null : reason,
        delivery: completed ? 'single' : null,
        fps: completed ? 24 : null,
        result: completed ? ready.result : null,
      },
    });
  });
  await login(page);
  await page.getByRole('tab', { name: '查询任务' }).click();
  const input = page.getByRole('textbox', { name: '任务编号' });
  const handoff = page.getByRole('link', { name: '导入已有 MP4' });
  await input.fill(job);
  await input.press('Enter');
  await expect(page.getByText(/作品受保护/)).toBeVisible();
  await expect(handoff).toHaveCount(0);
  await input.fill(id);
  await input.press('Enter');
  await expect(page.getByRole('button', { name: '保存 MP4' })).toBeVisible();
  await expect(page.getByText(/首次失败/)).toHaveCount(0);
  await expect(handoff).toHaveCount(0);
});

test('私有文件领取报错可重试，删除前须再次确认', async ({ page }) => {
  let deleted = false;
  let attempts = 0;
  await page.route('**/api/imports', (route) =>
    route.fulfill({ json: { ...inventory, items: deleted ? [] : [ready] } }),
  );
  await page.route('**/api/imports/' + id + '/file', async (route) => {
    if (route.request().method() === 'DELETE') {
      deleted = true;
      return route.fulfill({ status: 204 });
    }
    attempts++;
    if (attempts === 1)
      return route.fulfill({ status: 503, json: { status: 503 } });
    return route.fulfill({
      contentType: 'video/mp4',
      headers: { 'content-disposition': 'attachment; filename="checked.mp4"' },
      body: fixture.buffer,
    });
  });
  await login(page);
  await page.getByRole('tab', { name: '导入视频' }).click();
  await page.getByRole('button', { name: '领取 MP4' }).click();
  await expect(page.getByText(/暂时无法领取文件/)).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '重新领取' }).click();
  expect((await download).suggestedFilename()).toBe('checked.mp4');
  await page.getByRole('button', { name: '删除素材' }).click();
  await page.getByRole('button', { name: '保留' }).click();
  expect(deleted).toBe(false);
  await page.getByRole('button', { name: '删除素材', exact: true }).click();
  await page.getByRole('button', { name: '确认删除素材' }).click();
  await expect(page.getByText(/暂无素材/)).toBeVisible();
  expect(deleted).toBe(true);
});
