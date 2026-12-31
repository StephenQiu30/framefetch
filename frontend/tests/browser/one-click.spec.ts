import { expect, test, type Page } from '@playwright/test';

const url = 'https://example.org/work?part=2';
const id = '96cfd811-519d-49db-a8b3-aa5336dd4244';
const receipt = { id, status: 'queued' };
const completed = {
  id,
  status: 'completed',
  result: {
    size: 128,
    width: 800,
    height: 450,
    duration: 12,
    sha256: 'a'.repeat(64),
  },
  retries: 0,
  failures: [],
  error: null,
  delivery: 'single',
};
const field = (page: Page) => page.getByRole('textbox', { name: '视频链接' });
const start = (page: Page) => page.getByRole('button', { name: '开始下载' });
const save = (page: Page) => page.getByRole('button', { name: '保存 MP4' });

async function paste(page: Page, text: string) {
  return field(page).evaluate((element, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    return !element.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, text);
}

async function open(
  page: Page,
  options: { waitForPost?: Promise<void>; firstFileError?: number } = {},
) {
  const history: string[] = [];
  await page.clock.install();
  await page.route('**/api/downloads**', async (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      history.push('submit');
      expect(request.postDataJSON()).toEqual({ url });
      await options.waitForPost;
      return route.fulfill({ status: 202, json: receipt });
    }
    if (request.url().endsWith('/file')) {
      expect(request.url()).toMatch(new RegExp('/' + id + '/file$'));
      history.push('file');
      if (
        options.firstFileError &&
        history.filter((v) => v === 'file').length === 1
      )
        return route.fulfill({
          status: options.firstFileError,
          json: { status: options.firstFileError },
        });
      return route.fulfill({
        contentType: 'video/mp4',
        headers: {
          'Content-Disposition': 'attachment; filename="example.mp4"',
        },
        body: 'test-only',
      });
    }
    history.push('status');
    return route.fulfill({ json: completed });
  });
  await page.goto('/workspace');
  await expect(field(page)).toBeVisible();
  return history;
}

async function finish(page: Page) {
  await expect(page.getByText('排队中', { exact: true })).toBeVisible();
  await page.clock.fastForward(4300);
  await expect(page.getByText('文件已就绪', { exact: true })).toBeVisible();
  await page.clock.fastForward(100);
}

test('粘贴内容先整体检查，包含第二个链接或凭据时不提交', async ({ page }) => {
  const events = await open(page);
  for (const s of [
    url + '\n' + url,
    url + ' '.repeat(4120) + url,
    url + '&token=private',
    '无链接',
  ]) {
    await field(page).fill(url);
    expect(await paste(page, s)).toBe(true);
    await expect(field(page)).toHaveValue('');
    await expect(start(page)).toBeDisabled();
    await expect(page.getByText(/未识别到唯一/)).toBeVisible();
  }
  expect(await paste(page, '复制链接\n「' + url + '」\n打开作品')).toBe(true);
  await expect(field(page)).toHaveValue(url);
  expect(events).toEqual([]);
});

test('本页明确提交后只领取一次，重新渲染不会再领', async ({ page }) => {
  const events = await open(page);
  await paste(page, '复制链接 ' + url + ' 分享');
  await start(page).click();
  const download = page.waitForEvent('download');
  await finish(page);
  expect((await download).suggestedFilename()).toBe('example.mp4');
  await expect(page.getByText(/查看浏览器下载列表/)).toBeVisible();
  await expect(save(page)).toBeVisible();
  await field(page).fill('https://example.org/next');
  await page.clock.fastForward(12000);
  expect(events).toEqual(['submit', 'status', 'file']);
});

test('自动领取失败只重领同一文件', async ({ page }) => {
  const events = await open(page, { firstFileError: 503 });
  await field(page).fill(url);
  await start(page).click();
  await expect(page.getByText('排队中', { exact: true })).toBeVisible();
  await page.clock.fastForward(4300);
  await page.getByRole('button', { name: '重新领取' }).waitFor();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '重新领取' }).click();
  expect(await (await download).failure()).toBeNull();
  expect(events).toEqual(['submit', 'status', 'file', 'file']);
});

for (const status of [404, 409]) {
  test(
    '自动领取返回 ' + status + '，复查后只允许手动领取',
    async ({ page }) => {
      const events = await open(page, { firstFileError: status });
      await field(page).fill(url);
      await start(page).click();
      await expect(page.getByText('排队中', { exact: true })).toBeVisible();
      await page.clock.fastForward(4300);
      await expect(
        page.getByText(status === 404 ? /未找到文件/ : /文件尚未就绪/),
      ).toBeVisible();
      await page.getByRole('button', { name: '刷新状态' }).click();
      await expect(save(page)).toBeEnabled();
      await page.clock.fastForward(9000);
      expect(events).toEqual(['submit', 'status', 'file', 'status']);
      const pending = page.waitForEvent('download');
      await save(page).click();
      expect(await (await pending).failure()).toBeNull();
      expect(events).toEqual(['submit', 'status', 'file', 'status', 'file']);
    },
  );
}

test.describe('浏览器阻止下载', () => {
  test.use({ acceptDownloads: false });
  test('不声称已保存，不循环自动领取', async ({ page }) => {
    const events = await open(page);
    await field(page).fill(url);
    await start(page).click();
    const pending = page.waitForEvent('download');
    await finish(page);
    expect(await (await pending).failure()).toBeTruthy();
    await expect(page.getByText(/查看浏览器下载列表/)).toBeVisible();
    await expect(save(page)).toBeEnabled();
    await page.clock.fastForward(12000);
    expect(events).toEqual(['submit', 'status', 'file']);
  });
});

for (const reason of [
  '切换页签',
  '回执前隐藏',
  '回执后隐藏',
  '手动刷新',
  '起草下一条',
  '关闭再开启自动刷新',
]) {
  test(reason + '后只显示手动保存', async ({ page }) => {
    let release!: () => void;
    const waitForPost = new Promise<void>((resolve) => {
      release = resolve;
    });
    const events = await open(page, { waitForPost });
    await field(page).fill(url);
    await start(page).click();
    await expect.poll(() => events.length).toBe(1);
    const hide = () =>
      page.evaluate(() => {
        Object.defineProperty(document, 'hidden', {
          value: true,
          configurable: true,
        });
        document.dispatchEvent(new Event('visibilitychange'));
        Reflect.deleteProperty(document, 'hidden');
        document.dispatchEvent(new Event('visibilitychange'));
      });
    if (reason === '回执前隐藏') await hide();
    release();
    await expect(page.getByText('排队中', { exact: true })).toBeVisible();
    if (reason === '回执后隐藏') await hide();
    if (reason === '起草下一条')
      await field(page).fill('https://example.org/next');
    if (reason === '关闭再开启自动刷新') {
      const toggle = page.getByRole('switch', { name: '自动刷新' });
      await toggle.click();
      await expect(toggle).not.toBeChecked();
      await toggle.click();
    }
    if (reason === '切换页签') {
      await page.getByRole('tab', { name: '查询任务' }).click();
      await page.getByRole('tab', { name: '新建下载' }).click();
    }
    if (reason === '手动刷新')
      await page.getByRole('button', { name: '刷新状态' }).click();
    else await finish(page);
    await expect(save(page)).toBeVisible();
    await page.clock.fastForward(9000);
    expect(events).toEqual(['submit', 'status']);
  });
}

test('异步粘贴返回时不覆盖用户刚输入的内容', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        readText: () =>
          new Promise<string>((r) => {
            window.addEventListener(
              'resolve-read',
              () => r('https://example.org/new'),
              { once: true },
            );
          }),
      },
    });
  });
  const events = await open(page);
  await page.getByRole('button', { name: '粘贴视频链接' }).click();
  await field(page).fill(url);
  await page.evaluate(() => window.dispatchEvent(new Event('resolve-read')));
  await expect(field(page)).toHaveValue(url);
  expect(events).toEqual([]);
});
