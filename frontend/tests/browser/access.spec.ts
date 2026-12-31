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
  await away.getByRole('link', { name: 'Framefetch 首页' }).click();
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
