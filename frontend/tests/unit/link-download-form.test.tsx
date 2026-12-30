import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { LinkDownloadForm } from '@/components/intake/link-download-form';

describe('LinkDownloadForm', () => {
  it('only reads the clipboard on request and preserves line breaks', async () => {
    const readText = vi.fn().mockResolvedValue('分享\nhttps://example.com');
    const change = vi.fn();
    vi.stubGlobal('navigator', { clipboard: { readText } });
    try {
      render(
        <LinkDownloadForm
          busy={false}
          disabled={false}
          invalid={false}
          hasResult={false}
          url=""
          onUrlChange={change}
          onInspect={vi.fn()}
        />,
      );
      expect(readText).not.toHaveBeenCalled();
      const paste = screen.getByRole('button', { name: '粘贴' });
      expect(paste).toHaveAttribute('data-size', 'icon');
      expect(paste).toHaveAttribute('title', '粘贴');
      fireEvent.click(screen.getByRole('button', { name: '粘贴' }));
      await vi.waitFor(() =>
        expect(change).toHaveBeenCalledWith('分享\nhttps://example.com'),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('preserves the draft when a long paste would cut off a link', async () => {
    const change = vi.fn();
    const text = `${'x'.repeat(4096)} https://example.com`;
    vi.stubGlobal('navigator', { clipboard: { readText: async () => text } });
    try {
      const props = {
        busy: false,
        disabled: false,
        invalid: false,
        hasResult: false,
        onUrlChange: change,
        onInspect: vi.fn(),
      };
      const { rerender } = render(<LinkDownloadForm {...props} url="" />);
      fireEvent.click(screen.getByRole('button', { name: '粘贴' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('4096');
      expect(change).not.toHaveBeenCalled();
      const field = screen.getByRole('textbox');
      rerender(<LinkDownloadForm {...props} url="draft" />);
      expect(
        fireEvent.paste(field, { clipboardData: { getData: () => text } }),
      ).toBe(false);
      expect(field).toHaveValue('draft');
      expect(change).not.toHaveBeenCalled();
      fireEvent.change(field, { target: { value: 'short' } });
      expect(screen.queryByRole('alert')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('clears the draft and returns focus without submitting', () => {
    const change = vi.fn();
    const inspect = vi.fn();
    render(
      <LinkDownloadForm
        busy={false}
        disabled={false}
        invalid={false}
        hasResult={false}
        url="draft"
        onUrlChange={change}
        onInspect={inspect}
      />,
    );
    expect(screen.queryByRole('button', { name: '粘贴' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '清空输入' }));
    expect(change).toHaveBeenCalledWith('');
    expect(screen.getByRole('textbox')).toHaveFocus();
    expect(inspect).not.toHaveBeenCalled();
  });

  it('keeps the multiline link field and submit action accessible', () => {
    const onInspect = vi.fn();
    const onUrlChange = vi.fn();

    render(
      <LinkDownloadForm
        busy={false}
        disabled={false}
        hasResult={false}
        invalid={false}
        onInspect={onInspect}
        onUrlChange={onUrlChange}
        url=""
      />,
    );

    const field = screen.getByRole('textbox', { name: '公开视频地址' });
    expect(field.tagName).toBe('TEXTAREA');
    const submit = screen.getByRole('button', { name: '解析视频' });
    expect(submit).toHaveAttribute('data-size', 'icon');
    expect(submit.textContent).toBe('');
    expect(submit).toHaveAttribute('title', '解析视频');
    expect(field.closest('[data-slot="card"]')).not.toHaveClass(
      'has-[textarea:focus-visible]:outline-2',
    );
    expect(field).toHaveAttribute('placeholder', '粘贴公开视频链接或分享文案');
    const controlRow = field.closest('[data-slot="field"]');
    expect(controlRow).toBe(
      screen
        .getByRole('button', { name: '解析视频' })
        .closest('[data-slot="field"]'),
    );
    expect(controlRow).toHaveAttribute('data-orientation', 'vertical');

    field.focus();
    expect(field).toHaveFocus();

    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onInspect).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'Enter', metaKey: true });
    expect(onInspect).toHaveBeenCalledTimes(1);

    fireEvent.change(field, {
      target: { value: '看看这个视频\nhttps://example.com/video' },
    });
    expect(onUrlChange).toHaveBeenCalledWith(
      '看看这个视频\nhttps://example.com/video',
    );

    fireEvent.click(screen.getByRole('button', { name: '解析视频' }));
    expect(onInspect).toHaveBeenCalledTimes(2);
  });
});
