import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  ContentIntakeHero,
  type IntakeMode,
} from '@/components/intake/content-intake-hero';

describe('ContentIntakeHero', () => {
  it('uses blue for service icons and a neutral selection indicator', () => {
    render(hero('link'));
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab.querySelector('svg')).toHaveClass('text-ring');
      expect(tab).not.toHaveClass('after:bg-foreground');
    }
  });

  it.each([
    ['link', '解析视频链接'],
    ['video', '导入本地视频'],
    ['screenplay', '导入剧本与字幕'],
    ['watermark', '视频去水印'],
  ] as const)('pairs %s with a decorative illustration', (mode, title) => {
    const { container } = render(hero(mode));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title);
    expect(
      container.querySelector(`svg[data-intake-art="${mode}"]`),
    ).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders the controlled intake mode immediately', () => {
    const { rerender } = render(hero('link'));

    expect(screen.getByRole('tabpanel', { name: '链接解析' })).toBeVisible();

    rerender(hero('video'));

    expect(screen.getByRole('tab', { name: '视频导入' })).toHaveAttribute(
      'data-state',
      'active',
    );
    expect(screen.getByRole('tab', { name: '视频导入' })).not.toHaveFocus();
    expect(screen.getByRole('tabpanel', { name: '视频导入' })).toBeVisible();
  });

  it('separates the public preview from the signed-in workspace', () => {
    const { rerender } = render(hero('link', true));
    expect(screen.getByRole('tablist')).toHaveAttribute(
      'data-variant',
      'default',
    );
    expect(screen.queryByRole('link', { name: '我的处理记录' })).toBeNull();
    rerender(hero('link'));
    expect(screen.getByRole('link', { name: '我的处理记录' })).toHaveAttribute(
      'href',
      '/history/activity',
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      '解析视频',
    );
  });

  it('keeps the source picker above the intake form at every viewport', () => {
    const { container } = render(hero('link'));

    expect(container.querySelector('[data-slot="tabs"]')).toHaveClass(
      'data-horizontal:flex-col',
    );
    expect(container.querySelector('[data-slot="tabs"]')).not.toHaveClass(
      'lg:flex-row',
    );
    expect(container.querySelector('[data-slot="tabs-list"]')).toHaveClass(
      'max-w-full',
    );
    expect(container.querySelector('[data-slot="tabs-list"]')).toHaveAttribute(
      'data-variant',
      'default',
    );
  });
});

function hero(mode: IntakeMode, guest = false) {
  return (
    <ContentIntakeHero
      guest={guest}
      disabled={false}
      linkForm={<div>链接表单</div>}
      mode={mode}
      onModeChange={() => undefined}
      screenplayForm={<div>剧本表单</div>}
      watermarkForm={<div>watermark form</div>}
      videoForm={<div>视频表单</div>}
    />
  );
}
