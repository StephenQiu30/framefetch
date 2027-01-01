import { expect, test } from '@playwright/test';

test.use({ baseURL: 'http://127.0.0.1:32110' });

test('访问口令保护页面和文件，退出撤销会话并清除其他标签页', async ({
  page,
  context,
  request,
  baseURL,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: '进入工作台' }).last().click();
  await expect(page).toHaveURL(/\/login$/);
  const api = '/api/downloads/233ef5fd-c0b7-4ddd-afe6-706b11e60000/file';
  expect((await request.get(api)).status()).toBe(401);
  const field = page.getByLabel('访问口令', { exact: true });
  await field.fill('invalid');
  await field.press('Enter');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    '口令不正确',
  );
  await field.fill(process.env.FRAMEFETCH_TEST_KEY!);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  const cookies = await context.cookies();
  const session = cookies.find(
    (cookie) => cookie.name === 'framefetch-session',
  );
  expect(session?.httpOnly).toBe(true);
  expect(session?.value).not.toContain(process.env.FRAMEFETCH_TEST_KEY);
  expect((await context.request.get('/api/session')).status()).toBe(204);
  expect(
    (
      await context.request.post('/api/downloads', {
        headers: { Origin: 'https://example.invalid' },
        data: { url: 'https://example.org/' },
      })
    ).status(),
  ).toBe(403);

  const second = await context.newPage();
  await second.goto(baseURL + '/workspace');
  await second
    .getByRole('textbox', { name: '视频链接' })
    .fill('private-marker');
  const away = await context.newPage();
  await away.goto(baseURL + '/workspace');
  await away.getByRole('textbox', { name: '视频链接' }).fill('private-marker');
  await away
    .getByRole('link', { name: '帧取 Framefetch 首页', exact: true })
    .click();
  await expect(away).toHaveURL(baseURL + '/');
  // Include the hidden Activity DOM, not just the current visible route.
  const privateInput = () =>
    away.evaluate(() =>
      [...document.querySelectorAll('input')].some((input) =>
        input.value.includes('private-marker'),
      ),
    );
  await expect.poll(privateInput).toBe(false);
  await page.getByRole('button', { name: '退出登录' }).click();
  await expect(page).toHaveURL(baseURL + '/');
  await expect(second).toHaveURL(/\/login$/);
  await expect(second.getByRole('textbox', { name: '视频链接' })).toHaveCount(
    0,
  );
  await away.goBack();
  await expect(away).toHaveURL(baseURL + '/login');
  expect(await privateInput()).toBe(false);
  const revoked = await request.get(api, {
    headers: { Cookie: 'framefetch-session=' + session!.value },
  });
  expect(revoked.status()).toBe(401);
});

test('最近下载读取失败后可重试，四张卡片同排，选择记录只查询原编号', async ({
  page,
  request,
}) => {
  expect((await request.get('/api/downloads')).status()).toBe(401);
  const rows = Array.from({ length: 4 }, (_, i) => ({
    id: '38695486-0955-4cc1-b402-9b29b53f4ab' + i,
    platform: 'YouTube',
    title: i === 1 ? '跨越两行的长标题'.repeat(5) : '预览测试 ' + i,
    poster: null,
    format: 'MP4',
    result: {
      width: 1280,
      height: 720,
      duration: 32,
      size: 512000,
      sha256: '0'.repeat(64),
    },
    accepted_at: new Date(2025, 1, 4 - i).toISOString(),
  }));
  let attempts = 0;
  const calls: string[] = [];
  await page.route('**/api/downloads**', (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith('/file')) return route.abort();
    calls.push(req.method() + ' ' + path);
    if (path === '/api/downloads')
      return ++attempts === 1
        ? route.fulfill({ status: 503 })
        : route.fulfill({ json: rows });
    return route.fulfill({
      json: { id: rows[3].id, status: 'queued', retries: 0 },
    });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page
    .getByLabel('访问口令', { exact: true })
    .fill(process.env.FRAMEFETCH_TEST_KEY!);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.getByRole('button', { name: '重试', exact: true }).click();
  const region = page.getByRole('region', { name: '最近下载' });
  const cards = region.locator('[data-slot=card]');
  await expect(cards).toHaveCount(4);
  const specs = cards.locator('[data-slot=card-description]');
  expect(
    await specs.evaluateAll(
      (nodes) =>
        new Set(nodes.map((node) => node.getBoundingClientRect().top)).size,
    ),
  ).toBe(1);
  expect(
    await cards.evaluateAll(
      (list) => new Set(list.map((el) => el.getBoundingClientRect().top)).size,
    ),
  ).toBe(1);
  await page.setViewportSize({ width: 390, height: 844 });
  const draft = page.getByRole('textbox', { name: '视频链接' });
  await draft.fill('https://example.org/draft');
  const last = region.getByRole('link').last();
  await last.focus();
  await expect(cards.last()).toBeInViewport({ ratio: 0.99 });
  await last.press('Enter');
  await expect(page).toHaveURL('/workspace?video=' + rows[3].id);
  await expect(
    page.getByRole('heading', { name: rows[3].title }),
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(region.getByRole('link')).toHaveCount(3);
  await region.getByRole('link').first().click();
  await expect(page).toHaveURL('/workspace?video=' + rows[0].id);
  await page.goBack();
  await expect(page).toHaveURL('/workspace?video=' + rows[3].id);
  await page.goBack();
  await expect(draft).toHaveValue('https://example.org/draft');
  await last.click();
  await page.getByRole('button', { name: '查看任务' }).click();
  await expect(page.getByRole('textbox', { name: '任务编号' })).toHaveValue(
    rows[3].id,
  );
  await expect(page.locator('aside time')).toHaveCount(0);
  expect(calls).toEqual([
    'GET /api/downloads',
    'GET /api/downloads',
    'GET /api/downloads/' + rows[3].id,
  ]);
});
