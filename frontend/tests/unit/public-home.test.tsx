import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PublicHome } from '@/components/intake/public-home';
import { I18nProvider } from '@/lib/i18n/i18n-provider';

describe('PublicHome', () => {
  it('keeps the public conversion and documentation paths available', () => {
    render(<PublicHome />);

    expect(screen.getByRole('link', { name: /创建本地账户/ })).toHaveAttribute(
      'href',
      '/user/register',
    );
    expect(screen.getByRole('link', { name: /查看源代码/ })).toHaveAttribute(
      'href',
      'https://github.com/StephenQiu30/framefetch',
    );
    expect(screen.getByRole('link', { name: /阅读部署说明/ })).toHaveAttribute(
      'href',
      'https://github.com/StephenQiu30/framefetch/blob/main/README.md#快速开始',
    );
    expect(screen.getByRole('link', { name: /^framefetch$/ })).toHaveAttribute(
      'href',
      'https://github.com/StephenQiu30/framefetch',
    );
    expect(
      screen.getByRole('link', { name: /^framefetch-electron$/ }),
    ).toHaveAttribute(
      'href',
      'https://github.com/StephenQiu30/framefetch-electron',
    );
    expect(
      screen.getByRole('link', { name: /^framefetch-app$/ }),
    ).toHaveAttribute('href', 'https://github.com/StephenQiu30/framefetch-app');
  });

  it('describes the downloader and its public content boundary', () => {
    render(<PublicHome />);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Framefetch 万能视频下载器',
      }),
    ).toBeInTheDocument();
    expect(
      within(
        screen.getByRole('region', { name: '下载、导入与分析' }),
      ).getByText(/检查公开、免费、非 DRM 的视频链接，选择实际可用的格式/),
    ).toBeInTheDocument();
    expect(
      within(
        screen.getByRole('region', { name: '下载、导入与分析' }),
      ).getByText(/导入有权处理的本地视频/),
    ).toBeInTheDocument();
  });

  it('switches the information descriptions with the locale', () => {
    render(
      <I18nProvider locale="en-US">
        <PublicHome />
      </I18nProvider>,
    );
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Framefetch video downloader',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Paste a public video link, choose a quality/),
    ).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Questions' })).toHaveTextContent(
      'What is Framefetch?',
    );
  });

  it('keeps the workflow as an ordered accessible list', () => {
    render(<PublicHome />);

    const workflow = screen.getByRole('list', { name: '使用步骤' });

    expect(workflow.tagName).toBe('OL');
    expect(within(workflow).getAllByRole('listitem')).toHaveLength(4);
  });

  it('can collapse and reopen all FAQ items, including after individual toggles', () => {
    render(<PublicHome />);
    const collapse = screen.getByRole('button', { name: '全部收起' });
    const questions = screen
      .getAllByRole('button')
      .filter(
        (button) => button.getAttribute('data-slot') === 'accordion-trigger',
      );
    expect(questions.length).toBeGreaterThan(1);
    fireEvent.click(collapse);
    for (const question of questions)
      expect(question).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(questions[0]);
    expect(questions[0]).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: '全部展开' }));
    for (const question of questions)
      expect(question).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps the welcome page free of structural card and separator chrome', () => {
    const { container } = render(<PublicHome />);

    expect(
      container.querySelector('[data-slot="card"]'),
    ).not.toBeInTheDocument();
    expect(
      container.querySelector('[data-slot="separator"]'),
    ).not.toBeInTheDocument();
  });
});
