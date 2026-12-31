import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// Exercise the shipped popup offline. Only the Chrome API surface is a fixture.
async function popup(page: Page, url: string, paired: boolean) {
  const actions: string[] = [];
  const origin = 'https://popup.invalid';
  const assets = new Set([
    'popup.html',
    'popup.css',
    'popup.js',
    'client.js',
    'recovery.js',
    'icon48.png',
  ]);
  page.on('pageerror', (error) => actions.push(error.name));
  await page.route('**/*', async (route) => {
    const target = new URL(route.request().url());
    const file = target.pathname.slice(1);
    if (target.origin === origin && assets.has(file))
      return route.fulfill({ path: resolve('../extension', file) });
    actions.push('unexpected request');
    await route.abort();
  });
  await page.exposeFunction('recordAction', (action: string) => {
    actions.push(action);
  });
  await page.addInitScript(
    ({ url, paired }) => {
      const scope = window as typeof window & {
        recordAction: (action: string) => Promise<void>;
        chrome?: Record<string, unknown>;
      };
      const record = scope.recordAction;
      const ignore = { addListener: () => undefined };
      const tab = { id: 4, windowId: 9, status: 'complete', url };
      window.addEventListener('change-target', (event) => {
        tab.url = (event as CustomEvent<string>).detail;
      });
      Object.assign((scope.chrome ??= {}), {
        runtime: { getManifest: () => ({ version: 'test' }) },
        tabs: {
          query: async () => [{ ...tab }],
          onUpdated: {
            addListener: (changed: (id: number, info: object) => void) =>
              window.addEventListener('navigate', () =>
                changed(tab.id, { status: 'loading' }),
              ),
          },
          onActivated: ignore,
          create: ({ url }: { url: string }) => record(url),
        },
        permissions: {
          contains: () => record('permission check'),
          request: () => record('permission request'),
        },
        storage: {
          session: {
            get: async () => ({
              pair: paired
                ? {
                    pair_id: crypto.randomUUID(),
                    port: '18111',
                    token: 'x'.repeat(43),
                  }
                : null,
            }),
            onChanged: ignore,
          },
        },
      });
    },
    { url, paired },
  );
  await page.goto(origin + '/popup.html');
  await expect(page.locator('#state')).toHaveText('本地识别');
  await expect(page.locator('#leave')).toBeVisible({ visible: paired });
  await expect(page.locator('#paired')).toBeHidden();
  await expect(page.locator('body')).not.toContainText('sentinel');
  return actions;
}

test('已配对时仅本地查看作品，导航即清空链接', async ({ page }) => {
  const link = 'https://www.youtube.com/watch?v=abcdefghijk';
  const actions = await popup(page, link + '&si=sentinel', true);
  await page.locator('#reveal').click();
  await expect(page.locator('#cleanLink')).toHaveText(link);
  expect(actions).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event('navigate')));
  await expect(page.locator('#cleanLink')).toBeEmpty();
  await expect(page.locator('#official')).toBeHidden();
  expect(actions).toEqual([]);
});

test('同一原帖切换附件后，点击帮助先复核当前目标', async ({ page }) => {
  const link = 'https://x.com/sentinel/status/123/video/';
  const actions = await popup(page, link + '1', false);
  await expect(page.locator('#reveal')).toBeHidden();
  await page.evaluate(
    (detail) =>
      window.dispatchEvent(new CustomEvent('change-target', { detail })),
    link + '2',
  );
  await page.locator('#official').click();
  await expect(page.locator('#notice')).toContainText('页面已变化');
  expect(actions).toEqual([]);
});

test('未配对时只在明确点击后打开固定的官方帮助', async ({ page }) => {
  const actions = await popup(page, 'https://x.com/sentinel/status/123', false);
  expect(actions).toEqual([]);
  await page.locator('#official').click();
  await expect
    .poll(() => actions)
    .toEqual(['https://help.x.com/en/using-x/x-videos']);
});

test('抖音短链未落地时不展开、不读回执也不提供单作品操作', async ({ page }) => {
  const actions = await popup(page, 'https://v.douyin.com/sentinel/', true);
  await expect(page.locator('#instructions')).toContainText('无法确认唯一作品');
  for (const id of ['official', 'reveal', 'prepare', 'receipt'])
    await expect(page.locator('#' + id)).toBeHidden();
  expect(actions).toEqual([]);
});
