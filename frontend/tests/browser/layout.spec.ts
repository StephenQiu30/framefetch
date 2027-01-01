import { expect, test } from '@playwright/test';

for (const path of ['/', '/workspace']) {
  test(path + ' 共用导航、正文及页脚，窄屏末项不被遮挡', async ({ page }) => {
    await page.goto(path);
    const footer = page.getByRole('contentinfo');
    const header = page.getByRole('banner');
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(footer).toHaveCount(1);
    await expect(footer.getByRole('navigation')).toHaveCount(3);
    await expect(footer.getByRole('link', { name: 'GitHub' })).toHaveAttribute(
      'href',
      'https://github.com/StephenQiu30/framefetch',
    );
    for (const width of [1869, 390, 320]) {
      await page.setViewportSize({ width, height: width === 1869 ? 875 : 700 });
      await page.evaluate(() => {
        const scroll = document.querySelector('[data-slot=page-scroll]')!;
        scroll.scrollTop = scroll.scrollHeight;
        window.scrollTo(0, document.body.scrollHeight);
      });
      const sizes = await footer.evaluate((el) => {
        const left = document
          .querySelector('main')!
          .getBoundingClientRect().left;
        return {
          gap: Math.abs(el.getBoundingClientRect().bottom - innerHeight),
          overflow: document.documentElement.scrollWidth - innerWidth,
          align: Math.abs(
            el.querySelector('a')!.getBoundingClientRect().left - left,
          ),
        };
      });
      expect(sizes.overflow).toBe(0);
      expect(sizes.align).toBeLessThanOrEqual(1);
      expect(sizes.gap).toBeLessThanOrEqual(1);
      expect((await header.boundingBox())?.y).toBe(0);
      await expect(
        footer.getByRole('link', { name: /Stephen Qiu/ }),
      ).toBeInViewport({ ratio: 1 });
    }
    const guide = footer.getByRole('button', { name: '使用指南' });
    await guide.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(guide).toBeFocused();
  });
}
test('工作台页脚查询保留草稿且不提交，页脚在首屏之后', async ({ page }) => {
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') writes.push(request.method());
  });
  await page.setViewportSize({ width: 1440, height: 1800 });
  await page.goto('/workspace');
  const input = page.getByRole('textbox', { name: '视频链接' });
  await input.fill('draft');
  const footer = page.getByRole('contentinfo');
  const box = await footer.boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(1800);
  await page.setViewportSize({ width: 390, height: 740 });
  await footer.getByRole('button', { name: '查询任务' }).click();
  await expect(
    page.getByRole('textbox', { name: '任务编号' }),
  ).toBeInViewport();
  await page.getByRole('tab', { name: '新建下载' }).click();
  await expect(input).toHaveValue('draft');
  expect(writes).toEqual([]);
});

test('脚本加载前输入的链接在工作台接管后保留', async ({ page }) => {
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/*.js*', async (route) => {
    await ready;
    await route.continue();
  });
  const field = page.getByRole('textbox', { name: '视频链接' });
  const draft = 'https://archive.org/details/big-buck-bunny-trailer';
  try {
    await page.goto('/workspace', { waitUntil: 'commit' });
    await field.fill(draft);
  } finally {
    release();
  }
  await expect(page.getByRole('button', { name: '开始下载' })).toBeEnabled();
  await expect(field).toHaveValue(draft);
});
