import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  ContentIntakeHero,
  type IntakeMode,
} from '@/components/intake/content-intake-hero';

describe('ContentIntakeHero', () => {
  it('uses neutral service icons and a neutral selection indicator', () => {
    render(hero('link'));
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab.querySelector('svg')).toHaveClass('text-muted-foreground');
      expect(tab).not.toHaveClass('after:bg-foreground');
    }
  });

  it.each([
    ['link', '先检查链接'],
    ['video', '选择你有权处理的 MP4'],
    ['screenplay', '上传剧本或字幕'],
    ['watermark', '仅处理你有权编辑的视频'],
  ] as const)('explains %s without decorative artwork', (mode, title) => {
    const { container } = render(hero(mode));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      '新建任务',
    );
    expect(container.querySelector('[aria-live="polite"]')).toHaveTextContent(
      title,
    );
    expect(
      container.querySelector(`svg[data-intake-art="${mode}"]`),
    ).toBeNull();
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

  it('shares the task header across session states', () => {
    const { rerender } = render(hero('link', true));
    expect(screen.getByRole('tablist')).toHaveAttribute(
      'data-variant',
      'default',
    );
    expect(
      screen.getByRole('heading', { level: 2, name: '新建任务' }),
    ).toBeVisible();
    rerender(hero('link'));
    expect(screen.getByRole('link', { name: '我的处理记录' })).toHaveAttribute(
      'href',
      '/history/activity',
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      '新建任务',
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
    expect(container.querySelector('[data-slot="tabs"]')).not.toHaveClass(
      'bg-muted',
    );
    expect(container.querySelector('[data-slot="tabs-list"]')).toHaveClass(
      'border-border',
      'bg-surface-elevated',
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

function hero(mode: IntakeMode, embedded = false) {
  return (
    <ContentIntakeHero
      embedded={embedded}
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
