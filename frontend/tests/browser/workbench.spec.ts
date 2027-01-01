import { expect, test, type Page } from '@playwright/test';

const id = '38695486-0955-4cc1-b402-9b29b53f4ab3';
const secondId = '44a9492c-d668-466f-a4f6-548919cdfb9d';
const example = 'https://example.org/video';
const result = {
  size: 86400000,
  width: 1920,
  height: 1080,
  duration: 206,
  sha256: 'abc123ef'.repeat(8),
};
const finished = {
  id,
  status: 'completed',
  retries: 0,
  failures: [],
  delivery: 'single',
  error: null,
  fps: 25,
  result,
};

async function lookup(page: Page) {
  await page.goto('/workspace');
  await page.getByRole('tab', { name: '新建下载' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: '查询任务' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  return page.getByRole('textbox', { name: '任务编号' });
}

test('单次提交、排队、离线重查、运行、复制编号和结果', async ({
  page,
  context,
}) => {
  let writes = 0;
  let reads = 0;
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.route('**/api/downloads', async (route) => {
    writes++;
    expect(route.request().postDataJSON()).toEqual({ url: example });
    await route.fulfill({ status: 202, json: { id, status: 'queued' } });
  });
  await page.route('**/api/downloads/' + id, async (route) => {
    reads++;
    if (reads === 1)
      return route.fulfill({ status: 502, json: { status: 502 } });
    await route.fulfill({
      json:
        reads === 2
          ? { ...finished, status: 'running', result: null }
          : finished,
    });
  });
  await page.goto('/workspace');
  const field = page.getByRole('textbox', { name: '视频链接' });
  await field.fill(example);
  await field.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.getByText('排队中', { exact: true })).toBeVisible();
  await expect(field).toHaveValue('');
  await expect(page.getByRole('button', { name: '开始下载' })).toBeDisabled();
  await page.getByRole('button', { name: '复制任务编号' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(id);
  const refresh = page.getByRole('button', { name: '刷新进度' });
  await refresh.click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    '状态可能已过期',
  );
  await expect(page.getByText(id, { exact: true })).toBeVisible();
  await refresh.click();
  await expect(page.getByText('正在处理', { exact: true })).toBeVisible();
  await refresh.click();
  await expect(page.getByText('文件已就绪', { exact: true })).toBeVisible();
  await expect(page.getByText('00:03:26', { exact: true })).toBeVisible();
  await expect(page.getByText('86.4 MB', { exact: true })).toBeVisible();
  expect(writes).toBe(1);
  expect(reads).toBe(3);
  expect(
    await page.evaluate(() => [localStorage.length, sessionStorage.length]),
  ).toEqual([0, 0]);
  expect(page.url()).not.toContain(id);
});

test('起草下一条链接不重启已中断的查询，重查不覆盖输入错误', async ({
  page,
}) => {
  let reads = 0;
  let writes = 0;
  await page.clock.install();
  await page.route('**/api/downloads', (route) => {
    writes++;
    return route.fulfill({ status: 202, json: { id, status: 'queued' } });
  });
  await page.route('**/api/downloads/' + id, (route) => {
    reads++;
    if (reads === 1)
      return route.fulfill({ status: 503, json: { status: 503 } });
    return route.fulfill({ json: finished });
  });
  await page.goto('/workspace');
  const field = page.getByRole('textbox', { name: '视频链接' });
  await field.fill(example);
  await field.press('Enter');
  await expect(page.getByText('排队中', { exact: true })).toBeVisible();
  const refresh = page.getByRole('button', { name: '刷新进度' });
  await refresh.click();
  const offline = page.getByText('进度更新失败');
  await expect(offline).toBeVisible();
  await field.fill(example + '/next');
  await page.getByRole('button', { name: '清空视频链接' }).click();
  await page.clock.fastForward(9000);
  await expect(offline).toBeVisible();
  expect(reads).toBe(1);
  await field.fill('incomplete');
  await field.press('Enter');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(offline).toBeVisible();
  await refresh.click();
  await expect(page.getByText('文件已就绪')).toBeVisible();
  await expect(offline).toHaveCount(0);
  await expect(field).toHaveValue('incomplete');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  expect(writes).toBe(1);
  expect(reads).toBe(2);
});

test('刷新时任务已不存在，提示留在任务面板，不标错下一条链接', async ({
  page,
}) => {
  await page.route('**/api/downloads', (route) =>
    route.fulfill({ status: 202, json: { id, status: 'queued' } }),
  );
  await page.route('**/api/downloads/' + id, (route) =>
    route.fulfill({ status: 404, json: { status: 404 } }),
  );
  await page.goto('/workspace');
  const field = page.getByRole('textbox', { name: '视频链接' });
  await field.fill(example);
  await field.press('Enter');
  await expect(page.getByText('排队中', { exact: true })).toBeVisible();
  await field.fill(example + '/next');
  await page.getByRole('button', { name: '刷新进度' }).click();
  await expect(page.getByText('未找到任务', { exact: true })).toBeVisible();
  await expect(field).toHaveValue(example + '/next');
  await expect(field).toHaveAttribute('aria-invalid', 'false');
  await expect(page.getByText('排队中', { exact: true })).toHaveCount(0);
  await expect(page.locator('footer time')).toHaveCount(0);
});

test('无效输入、422 和受理结果未知均不重复写入', async ({ page }) => {
  let writes = 0;
  await page.route('**/api/downloads', async (route) => {
    writes++;
    if (writes === 1)
      return route.fulfill({ status: 422, json: { detail: 'do-not-display' } });
    await route.abort();
  });
  await page.goto('/workspace');
  const field = page.getByRole('textbox', { name: '视频链接' });
  for (const text of [
    'not-a-link',
    'https://name:secret@example.org/path',
    example,
  ]) {
    await field.fill(text);
    await field.press('Enter');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
  }
  expect(writes).toBe(1);
  await expect(page.getByText('do-not-display')).toHaveCount(0);
  await field.fill(example + '/other');
  await field.press('Enter');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    '尚未确认是否受理',
  );
  await expect(page.getByRole('button', { name: '开始下载' })).toBeDisabled();
  await page.keyboard.press('Enter');
  expect(writes).toBe(2);
});

test('更换编号丢弃迟到的结果，失败原因脱敏', async ({ page }) => {
  let done!: () => void;
  const hold = new Promise<void>((resolve) => {
    done = resolve;
  });
  await page.route('**/api/downloads/' + id, async (route) => {
    await hold;
    await route.fulfill({ json: finished }).catch(() => {});
  });
  await page.route('**/api/downloads/' + secondId, (route) =>
    route.fulfill({
      json: {
        ...finished,
        id: secondId,
        status: 'failed',
        result: null,
        error: 'private-internal-marker',
      },
    }),
  );
  const field = await lookup(page);
  await field.fill(id);
  const pending = page.waitForRequest('**/api/downloads/' + id);
  await field.press('Enter');
  await pending;
  await field.fill(secondId);
  await field.press('Enter');
  await expect(page.getByText('未能完成下载')).toBeVisible();
  done();
  await expect(page.getByText(secondId, { exact: true })).toBeVisible();
  await expect(page.getByText('private-internal-marker')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '保存 MP4' })).toHaveCount(0);
});

test('查询拒绝、缺失结果与缺失帧率', async ({ page }) => {
  let reads = 0;
  await page.route('**/api/downloads/' + id, (route) => {
    ++reads;
    if (reads === 1)
      return route.fulfill({ status: 404, json: { status: 404 } });
    return route.fulfill({
      json: { ...finished, fps: null, result: reads === 2 ? null : result },
    });
  });
  const field = await lookup(page);
  await field.fill('123');
  await field.press('Enter');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    '完整的任务编号',
  );
  await field.fill(id);
  await field.press('Enter');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    '未找到任务',
  );
  await field.press('Enter');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    '进度更新失败',
  );
  await expect(page.getByRole('button', { name: '保存 MP4' })).toHaveCount(0);
  await field.press('Enter');
  await expect(page.getByText('1920 × 1080', { exact: true })).toBeVisible();
  await expect(page.getByText(/fps/)).toHaveCount(0);
});

test('刷新时只保留顶部页签，不在地址或浏览器存储中保留输入', async ({
  page,
}) => {
  const field = await lookup(page);
  await field.fill(id);
  await expect(page).toHaveURL(/\/workspace\?tab=lookup$/);
  await page.reload();
  await expect(page.getByRole('tab', { name: '查询任务' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(field).toHaveValue('');
  await page.getByRole('tab', { name: '新建下载' }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  const link = page.getByRole('textbox', { name: '视频链接' });
  await link.fill('bad-input');
  await page.getByRole('button', { name: '开始下载' }).click();
  await expect(link).toHaveAttribute('aria-invalid', 'true');
  await expect(link).toBeFocused();
  await expect(page).toHaveURL(/\/workspace$/);
  expect(
    await page.evaluate(() => [localStorage.length, sessionStorage.length]),
  ).toEqual([0, 0]);
});

for (const width of [390, 1440]) {
  test(
    width + 'px 领取未就绪和暂不可读后重试，文件由浏览器接管',
    async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({
        colorScheme: width === 390 ? 'light' : 'dark',
      });
      const requests: string[] = [];
      await page.route('**/api/downloads**', (route) => {
        const req = route.request();
        requests.push(req.method());
        if (req.url().endsWith('/file')) {
          if (requests.length === 2)
            return route.fulfill({ status: 409, json: { status: 409 } });
          if (requests.length === 4)
            return route.fulfill({ status: 503, json: { status: 503 } });
          return route.fulfill({
            contentType: 'video/mp4',
            headers: {
              'Content-Disposition': 'attachment; filename="sample.mp4"',
            },
            body: 'test-only-file',
          });
        }
        return route.fulfill({ json: finished });
      });
      const field = await lookup(page);
      await field.fill(id);
      await field.press('Enter');
      const save = page.getByRole('button', { name: '保存 MP4' });
      await expect(save).toBeInViewport({ ratio: 1 });
      await save.click();
      await expect(page.getByText(/文件尚未就绪/)).toBeVisible();
      await page.getByRole('button', { name: '刷新进度' }).click();
      await save.click();
      await expect(page.getByText(/暂时无法获取文件/)).toBeVisible();
      await expect(
        page.getByRole('button', { name: '重新获取' }),
      ).toBeInViewport({ ratio: 1 });
      const downloadable = page.waitForEvent('download');
      await page.getByRole('button', { name: '重新获取' }).click();
      const download = await downloadable;
      expect(download.suggestedFilename()).toBe('sample.mp4');
      expect(await download.failure()).toBeNull();
      expect(requests).toEqual(['GET', 'GET', 'GET', 'GET', 'GET']);
      await expect(page.getByText(/已保存到本地/)).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    },
  );
}

test('粘贴与复制权限被拒绝时保留手工路径，失效的回执不属于新链接', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
  });
  let writes = 0;
  await page.route('**/api/downloads', (route) => {
    if (++writes === 1)
      return route.fulfill({ status: 202, json: { id, status: 'queued' } });
    return route.abort();
  });
  await page.goto('/workspace');
  const link = page.getByRole('textbox', { name: '视频链接' });
  await page.getByRole('button', { name: '粘贴视频链接' }).click();
  await expect(page.getByText(/手动粘贴/)).toBeVisible();
  await expect(link).toBeFocused();
  await link.fill(example);
  await link.press('Enter');
  await page.getByRole('button', { name: '复制任务编号' }).click();
  await expect(page.getByText(/手动复制/)).toBeVisible();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(id);
  await link.fill(example + '/new');
  await link.press('Enter');
  await expect(page.getByText('受理结果待确认')).toBeVisible();
  await expect(page.getByText(id)).toHaveCount(0);
  expect(writes).toBe(2);
});

test('仅可见任务自动刷新，进入终态后停止轮询', async ({ page }) => {
  let reads = 0;
  await page.route('**/api/downloads/' + id, (route) => {
    reads++;
    return route.fulfill({
      json:
        reads === 1
          ? { ...finished, status: 'running', result: null }
          : finished,
    });
  });
  await page.clock.install();
  const field = await lookup(page);
  await field.fill(id);
  await field.press('Enter');
  await expect(page.getByText('正在处理', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: '新建下载' }).click();
  await page.clock.fastForward(8500);
  expect(reads).toBe(1);
  await page.getByRole('tab', { name: '查询任务' }).click();
  await page.clock.fastForward(4200);
  await expect(page.getByText('文件已就绪', { exact: true })).toBeVisible();
  await page.clock.fastForward(9000);
  expect(reads).toBe(2);
});

test('从顶部页签进入编号查询，清空字段不会提交或保留旧结果', async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route('**/api/downloads**', (route) => {
    requests.push(route.request().method());
    return route.fulfill({ json: finished });
  });
  await page.goto('/workspace');
  const url = page.getByRole('textbox', { name: '视频链接' });
  await url.fill(example);
  await page.getByRole('button', { name: '清空视频链接' }).click();
  await expect(url).toHaveValue('');
  await expect(url).toBeFocused();
  await expect(page.getByText('暂无下载任务')).toHaveCount(0);
  await page.getByRole('tab', { name: '查询任务' }).press('Enter');
  await expect(page).toHaveURL(/\/workspace\?tab=lookup$/);
  const number = page.getByRole('textbox', { name: '任务编号' });
  await expect(number).toBeVisible();
  expect(requests).toEqual([]);
  await number.fill(id);
  await number.press('Enter');
  await expect(page.getByText('文件已就绪')).toBeVisible();
  await page.getByRole('button', { name: '清空任务编号' }).click();
  await expect(number).toHaveValue('');
  await expect(number).toBeFocused();
  await expect(page.getByText('等待查询')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '保存 MP4' })).toHaveCount(0);
  await expect(page.getByText(id)).toHaveCount(0);
  await expect(page.locator('footer time')).toHaveCount(0);
  expect(requests).toEqual(['GET']);
});

test('自动刷新可暂停和恢复，时间只在收到有效状态时更新', async ({ page }) => {
  let reads = 0;
  await page.clock.install();
  await page.route('**/api/downloads/' + id, (route) => {
    reads++;
    if (reads === 2)
      return route.fulfill({ status: 503, json: { status: 503 } });
    return route.fulfill({
      json:
        reads < 4 ? { ...finished, status: 'running', result: null } : finished,
    });
  });
  await page.goto('/workspace');
  const toggle = page.getByRole('switch', { name: '自动刷新' });
  await expect(toggle).toBeChecked();
  await toggle.press('Space');
  await page.getByRole('tab', { name: '查询任务' }).click();
  await expect(toggle).not.toBeChecked();
  const field = page.getByRole('textbox', { name: '任务编号' });
  await field.fill(id);
  await field.press('Enter');
  const checked = page.locator('footer time');
  await expect(checked).toBeVisible();
  const time = await checked.getAttribute('datetime');
  expect(time).toBeTruthy();
  await page.clock.fastForward(9000);
  expect(reads).toBe(1);
  const refresh = page.getByRole('button', { name: '刷新进度' });
  await refresh.click();
  await expect(page.getByText('进度更新失败')).toBeVisible();
  await page.setViewportSize({ width: 360, height: 520 });
  await expect(field).toHaveValue(id);
  await expect(toggle).not.toBeChecked();
  await page.setViewportSize({ width: 390, height: 520 });
  expect(reads).toBe(2);
  expect(await checked.getAttribute('datetime')).toBe(time);
  await toggle.click();
  await page.clock.fastForward(9000);
  expect(reads).toBe(2);
  await refresh.click();
  await expect(page.getByText('进度更新失败')).toHaveCount(0);
  await expect(checked).not.toHaveAttribute('datetime', time!);
  await page.clock.fastForward(4300);
  await expect(page.getByText('文件已就绪')).toBeVisible();
  await page.clock.fastForward(8500);
  expect(reads).toBe(4);
});

test('工作台只渲染操作控件，窄屏和明暗主题下可读长编号及校验摘要', async ({
  page,
}) => {
  await page.route('**/api/downloads/' + id, (route) =>
    route.fulfill({ json: finished }),
  );
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const input = await lookup(page);
  await page.setViewportSize({ width: 320, height: 844 });
  const paste = page.getByRole('button', { name: '粘贴任务编号' });
  await expect(paste).toBeVisible();
  const box = await paste.boundingBox();
  expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
  await input.fill(id);
  await expect(paste).toHaveCount(0);
  await input.press('Enter');
  await expect(page.getByText('文件已就绪')).toBeVisible();
  await expect(page.locator('main canvas')).toHaveCount(0);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({
      colorScheme: width === 320 || width === 1440 ? 'dark' : 'light',
    });
    await expect(page.getByRole('button', { name: '保存 MP4' })).toBeInViewport(
      { ratio: 1 },
    );
    await expect(page.getByText(result.sha256)).toBeVisible();
    await expect(
      page.getByRole('button', { name: '复制任务编号' }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (width <= 390) {
      for (const name of ['清空任务编号', '复制任务编号', '复制SHA-256']) {
        const box = await page.getByRole('button', { name }).boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
        expect(box?.width).toBeGreaterThanOrEqual(44);
      }
    }
  }
});

test('单一工作台保留吸顶吸底和草稿，刷新清空输入', async ({ page }) => {
  await page.goto('/workspace');
  await expect(page.locator('header')).toHaveCSS('position', 'sticky');
  await expect(page.locator('footer')).toHaveCSS('position', 'sticky');
  await expect(
    page.getByRole('button', { name: /切换到.*模式|切换到工具布局/ }),
  ).toHaveCount(0);
  const field = page.getByRole('textbox', { name: '视频链接' });
  await field.fill(example);
  await page.getByRole('tab', { name: '查询任务' }).click();
  await page.getByRole('tab', { name: '新建下载' }).click();
  await expect(field).toHaveValue(example);
  await expect(page).toHaveURL(/workspace$/);
  await page.reload();
  await expect(field).toHaveValue('');
  expect(
    await page.evaluate(() => [localStorage.length, sessionStorage.length]),
  ).toEqual([0, 0]);
});
test('等待回执时调整窗口不重发，长结果在顶底栏之间滚动', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 520 });
  let writes = 0;
  let resume!: () => void;
  const pending = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route('**/api/downloads', async (route) => {
    writes++;
    await pending;
    await route.fulfill({ status: 202, json: { id, status: 'queued' } });
  });
  await page.goto('/workspace');
  await page.getByRole('switch', { name: '自动刷新' }).click();
  const field = page.getByRole('textbox', { name: '视频链接' });
  await field.fill(example);
  await field.press('Enter');
  await expect(page.getByText('正在等待受理回执…')).toBeVisible();
  await page.setViewportSize({ width: 360, height: 520 });
  await expect(field).toHaveValue(example);
  resume();
  await expect(page.getByText(id, { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 520 });
  await expect(page.getByText(id, { exact: true })).toBeVisible();
  expect(writes).toBe(1);
  for (const fraction of [0.5, 1]) {
    const offsets = await page.locator('main').evaluate((main, f) => {
      main.scrollTop = (main.scrollHeight - main.clientHeight) * f;
      return [
        main.scrollTop,
        document.querySelector('header')!.getBoundingClientRect().top,
        innerHeight -
          document.querySelector('footer')!.getBoundingClientRect().bottom,
      ];
    }, fraction);
    expect(offsets[0]).toBeGreaterThan(0);
    expect(offsets.slice(1)).toEqual([0, 0]);
  }
});
