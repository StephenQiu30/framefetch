import { expect, test } from '@playwright/test';

test('公开预览不响应操作，页内导航、主题、帮助和焦点恢复', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: '跳到主要内容' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    '把视频保存到本地',
  );
  const preview = page.getByRole('img', { name: /工作台示例/ });
  await expect(preview).toBeVisible();
  await expect(preview.getByRole('button')).toHaveCount(0);
  await expect(page.locator('canvas')).toHaveCount(0);
  const help = page
    .getByRole('banner')
    .getByRole('button', { name: '使用指南' });
  await help.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toContainText('保留任务编号');
  await page.keyboard.press('Escape');
  await expect(help).toBeFocused();
  await page.getByRole('button', { name: '外观设置' }).click();
  await page.getByRole('menuitemradio', { name: '深色' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('link', { name: '查看流程' }).click();
  await expect(page).toHaveURL(/#steps$/);
  await expect(page.locator('#steps')).toBeInViewport();
});

test('WebGL 被禁用或减少动效时仍能进入工作台', async ({ page }) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value: function (type: string, ...args: unknown[]) {
        if (type === 'webgl2') return null;
        return Reflect.apply(get, this, [type, ...args]);
      },
    });
  });
  await page.emulateMedia({
    reducedMotion: 'no-preference',
    colorScheme: 'dark',
  });
  await page.goto('/');
  await expect(page.locator('img[src="/signal.webp"]')).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('link', { name: '进入工作台' }).last().click();
  await expect(page.getByRole('tab', { name: '新建下载' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('在窄屏使用键盘切换主题和工作台，操作目标高度足够', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const appearance = page.getByRole('button', { name: '外观设置' });
  await appearance.focus();
  await appearance.press('Enter');
  const options = page.getByRole('menuitemradio');
  await expect(options).toHaveCount(3);
  for (const option of await options.all())
    expect((await option.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Escape');
  await expect(appearance).toBeFocused();
  await page.getByRole('link', { name: '进入工作台' }).press('Enter');
  await expect(page.getByRole('textbox', { name: '视频链接' })).toBeVisible();
  for (const element of await page
    .locator('a:visible,button:visible,input:visible')
    .all()) {
    const box = await element.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
});
