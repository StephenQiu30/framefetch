import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ProductPreview } from '@/components/intake/product-preview';
import { I18nProvider } from '@/lib/i18n/i18n-provider';

it('keeps the selected shot in sync across preview tabs', () => {
  render(
    <I18nProvider locale="en-US">
      <ProductPreview />
    </I18nProvider>,
  );
  fireEvent.keyDown(screen.getByRole('tab', { name: /AI analysis/i }), {
    key: 'Enter',
  });
  fireEvent.click(screen.getByText('00:04'));
  expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Under sail');
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Script' }), {
    key: 'Enter',
  });
  expect(screen.getByText(/wind fills/)).toBeTruthy();
  fireEvent.click(screen.getByText('00:09'));
  expect(screen.getByText(/beacon lights/)).toBeTruthy();
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Media' }), {
    key: 'Enter',
  });
  expect(screen.getByText('3 s')).toBeTruthy();
});

it('runs the workspace locally and carries the chosen format into the report', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  try {
    render(<ProductPreview />);
    const link = screen.getByRole('textbox', { name: '公开视频地址' });
    expect(link).toHaveValue('https://example.com/videos/dusk');
    fireEvent.click(screen.getByRole('button', { name: '解析媒体' }));
    fireEvent.click(await screen.findByRole('radio', { name: '720p' }));
    fireEvent.click(screen.getByRole('button', { name: '开始下载' }));
    expect(
      screen.getByRole('heading', { name: '下载进度' }),
    ).toBeInTheDocument();
    expect(screen.getByText('模拟下载中')).toBeVisible();
    const analyze = await screen.findByRole(
      'button',
      { name: '开始 AI 分析' },
      { timeout: 5000 },
    );
    expect(screen.getByText('模拟完成')).toBeVisible();
    expect(screen.queryByText('服务端已完成')).not.toBeInTheDocument();
    fireEvent.click(analyze);
    fireEvent.keyDown(
      await screen.findByRole('tab', { name: '素材信息' }, { timeout: 3000 }),
      { key: 'Enter' },
    );
    expect(screen.getByText('1280 × 720')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重新体验' }));
    expect(screen.getByRole('textbox', { name: '公开视频地址' })).toHaveValue(
      'https://example.com/videos/dusk',
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    fetchSpy.mockRestore();
  }
});

it('cancels pending work when starting over and switches between examples', async () => {
  render(<ProductPreview />);
  fireEvent.click(screen.getByRole('radio', { name: /雪线之上/ }));
  expect(screen.getByRole('textbox')).toHaveValue(
    'https://example.com/videos/ridge',
  );
  fireEvent.click(screen.getByRole('button', { name: '解析媒体' }));
  fireEvent.click(screen.getByRole('button', { name: '重新体验' }));
  expect(screen.getByRole('textbox')).toHaveValue(
    'https://example.com/videos/dusk',
  );
  expect(screen.queryByRole('radio', { name: '720p' })).toBeNull();
});

it('localizes inspection and download without suggesting a file was actually saved', async () => {
  render(
    <I18nProvider locale="en-US">
      <ProductPreview />
    </I18nProvider>,
  );
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Quality' }), {
    key: 'Enter',
  });
  expect(screen.getByText('Public link')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Start download' }));
  expect(
    screen.getByRole('heading', { name: 'Download progress' }),
  ).toBeVisible();
  expect(screen.getByText('Processing stages')).toBeVisible();
  expect(
    await screen.findByText('Simulated check passed', {}, { timeout: 5000 }),
  ).toBeVisible();
  expect(screen.getByText(/saves no files/)).toBeVisible();
  expect(
    screen.getByRole('combobox', { name: 'Output language' }),
  ).toHaveTextContent('English');
});
