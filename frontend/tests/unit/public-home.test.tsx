import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GuideReference } from '@/components/intake/guide-reference';
import { PublicHome } from '@/components/intake/public-home';
import { I18nProvider } from '@/lib/i18n/i18n-provider';
import { renderWithToasts } from '../helpers/query-render';

const preview = vi.hoisted(() => vi.fn());
vi.mock('@/api/inspections', () => ({ previewPublicVideo: preview }));

describe('PublicHome', () => {
  it('inspects the pasted share text and clears the result on edit', async () => {
    preview.mockResolvedValueOnce({
      title: '公开作品',
      source_url: 'https://www.douyin.com/video/7674500434279406214',
      duration_seconds: 19,
      thumbnail: null,
      formats: ['1080p MP4'],
    });
    renderWithToasts(<PublicHome />);
    const input = screen.getByLabelText('公开视频地址');
    expect(input.tagName).toBe('TEXTAREA');
    expect(input).not.toHaveAttribute('readonly');
    const url = '分享 https://v.douyin.com/SAOR-qr2dcw/ 打开抖音';
    fireEvent.change(input, { target: { value: url } });
    fireEvent.click(screen.getByRole('button', { name: '解析视频' }));
    expect(await screen.findByText('公开作品')).toHaveAttribute(
      'href',
      'https://www.douyin.com/video/7674500434279406214',
    );
    expect(preview).toHaveBeenCalledWith(
      { kind: 'public_url', url },
      expect.anything(),
    );
    expect(screen.getByText('1080p MP4')).toBeVisible();
    fireEvent.change(input, { target: { value: 'other' } });
    expect(screen.queryByText('公开作品')).toBeNull();
  });
  it('uses a live request for the sample and surfaces failures as a toast', async () => {
    preview.mockRejectedValueOnce(new Error('offline'));
    const { container } = renderWithToasts(<PublicHome />);
    fireEvent.click(screen.getByRole('button', { name: '解析示例链接' }));
    expect(preview).toHaveBeenCalledWith(
      { kind: 'public_url', url: 'https://v.douyin.com/SAOR-qr2dcw/' },
      expect.anything(),
    );
    expect(await screen.findByRole('listitem')).toHaveAttribute(
      'data-sonner-toast',
    );
    expect(container.querySelector('#shots')).toBeNull();
  });
  it('links the real cover to the supplied video', () => {
    render(<PublicHome />);
    expect(
      screen.getByRole('link', { name: /好像只能礼貌地问候/ }),
    ).toHaveAttribute('href', 'https://v.douyin.com/SAOR-qr2dcw/');
    expect(screen.queryByRole('link', { name: '我的处理记录' })).toBeNull();
  });
  it('keeps the public conversion and documentation paths available', () => {
    render(<PublicHome />);

    expect(screen.getByRole('link', { name: /开始使用/ })).toHaveAttribute(
      'href',
      '/user/register',
    );
    expect(screen.getByRole('link', { name: /查看源代码/ })).toHaveAttribute(
      'href',
      'https://github.com/StephenQiu30/framefetch',
    );
    render(<GuideReference />);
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
        name: /把视频和剧本放在一起，\s*逐镜看清故事如何展开。/,
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '常见问题' })).toBeNull();
    render(<GuideReference />);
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
        <GuideReference />
      </I18nProvider>,
    );
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: /Bring video and scripts together.\s*See how each shot tells the story./,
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
    render(<GuideReference />);

    const workflow = screen.getByRole('list', { name: '使用步骤' });

    expect(workflow.tagName).toBe('OL');
    expect(within(workflow).getAllByRole('listitem')).toHaveLength(4);
  });

  it('can collapse and reopen all FAQ items, including after individual toggles', () => {
    render(<GuideReference />);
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

  it('groups only the guest preview in a single card', () => {
    const { container } = render(<PublicHome />);

    expect(container.querySelectorAll('[data-slot="card"]')).toHaveLength(1);
    expect(
      container.querySelector('#preview [data-slot="card"]'),
    ).toContainElement(screen.getByLabelText('公开视频地址'));
    expect(
      container.querySelector('[data-slot="separator"]'),
    ).not.toBeInTheDocument();
  });
});
