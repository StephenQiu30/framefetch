import { expect, test } from '@playwright/test';

for (const width of [1440, 390]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`${width}px 跟随系统${theme}主题`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme: theme });
      const unexpected: string[] = [];
      page.on('pageerror', (error) => unexpected.push(error.message));
      page.on('request', (request) => {
        const url = new URL(request.url());
        if (
          url.origin !== baseURL ||
          url.pathname.startsWith('/api/') ||
          request.method() !== 'GET'
        ) {
          unexpected.push(url.pathname);
        }
      });
      await page.goto('/');
      const root = page.locator('html');
      await expect(root).toHaveClass(new RegExp(theme));
      await expect(root).toHaveCSS('color-scheme', theme);
      await expect(page.locator('body')).toHaveCSS('font-family', /geist/i);
      const styles = await page.evaluate(async () => {
        await document.fonts.ready;
        const body = getComputedStyle(document.body);
        return {
          background: body.backgroundColor,
          foreground: body.color,
          overflow: document.documentElement.scrollWidth > innerWidth,
          stored: localStorage.length + sessionStorage.length,
        };
      });
      expect(styles.overflow).toBe(false);
      expect(styles.stored).toBe(0);
      expect(styles.background).not.toBe(styles.foreground);
      await page.emulateMedia({
        colorScheme: theme === 'dark' ? 'light' : 'dark',
      });
      await expect(page.locator('body')).not.toHaveCSS(
        'background-color',
        styles.background,
      );
      expect(unexpected).toEqual([]);
    });
  }
}
