import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkspaceHome } from '@/components/intake/workspace-home';
import { TooltipProvider } from '@/components/ui/tooltip';
import { job } from '../fixtures/download-fixtures';
import { render } from '../helpers/query-render';

const runtime = vi.hoisted(() => ({
  history: {
    data: null as API.DownloadHistoryResponse | null,
    loading: false,
    error: null as string | null,
  },
  historyHook: vi.fn(),
}));
vi.mock('@/components/downloads/use-download-history', () => ({
  useDownloadHistory: (params: unknown) => {
    runtime.historyHook(params);
    return { ...runtime.history, retry: vi.fn() };
  },
}));

vi.mock('@/components/auth/auth-provider', async (importOriginal) => ({
  ...(await importOriginal()),
  useAuth: () => ({ user: { id: 'intent-test-owner', role: 'user' } }),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

describe('WorkspaceHome', () => {
  beforeEach(() => {
    runtime.history = { data: null, loading: false, error: null };
    runtime.historyHook.mockClear();
  });
  it('opens directly on tasks without the landing page', () => {
    render(
      <TooltipProvider>
        <WorkspaceHome />
      </TooltipProvider>,
    );

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      '新建任务',
    );
    expect(screen.queryByRole('link', { name: '新建任务' })).toBeNull();
    expect(screen.queryByRole('tablist', { name: '分镜示例' })).toBeNull();
    expect(screen.queryByText(/在自己的服务器上运行帧取/)).toBeNull();
    const cards = document.querySelectorAll(
      '[data-slot="workspace-home"] [data-slot="card"]',
    );
    expect(cards).toHaveLength(1);
    expect(cards[0]).toContainElement(screen.getByLabelText('公开视频地址'));
    expect(
      screen
        .getByRole('heading', { name: '下载任务' })
        .closest('[data-slot="card"]'),
    ).toBeNull();
    for (const card of cards)
      expect(card.querySelector('[role="tablist"]')).toHaveClass(
        'border-border',
        'bg-surface-elevated',
      );
    expect(screen.queryByRole('navigation', { name: '工作区' })).toBeNull();
    expect(screen.getByLabelText('公开视频地址')).toBeInTheDocument();
    expect(
      screen.getByRole('tablist', { name: '选择内容来源' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '链接解析' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '视频导入' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '剧本导入' })).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: '新建下载' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('选择素材，')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: '查看平台状态' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('平台身份来自你的 Chrome'),
    ).not.toBeInTheDocument();
    expect(runtime.historyHook).toHaveBeenCalledWith({ page: 1, page_size: 4 });
  });
  it('requests the selected download status and can return to recent tasks', () => {
    render(
      <TooltipProvider>
        <WorkspaceHome />
      </TooltipProvider>,
    );
    for (const [name, status] of [
      ['失败', 'failed'],
      ['已完成', 'succeeded'],
      ['最近', undefined],
    ] as const) {
      fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
      expect(runtime.historyHook).toHaveBeenLastCalledWith({
        page: 1,
        page_size: 4,
        status,
      });
    }
  });
  it('renders recent covers with status, source and time, keeping active progress', () => {
    runtime.history.data = {
      items: ['running', 'succeeded', 'failed', 'queued'].map(
        (status, index) => ({
          ...job(status as API.DownloadStatus),
          id: `recent-${index}`,
          title: `下载 ${index}`,
          format_name: '1080P MP4',
        }),
      ),
      page: 1,
      page_size: 4,
      total: 4,
      summary: { total: 4, succeeded: 1, failed: 1, active: 2 },
    };
    render(
      <TooltipProvider>
        <WorkspaceHome />
      </TooltipProvider>,
    );
    expect(
      document.querySelectorAll('[data-slot="recent-download-cover"]'),
    ).toHaveLength(4);
    expect(
      screen.getByRole('progressbar', { name: '下载 0 下载进度' }),
    ).toHaveAttribute('aria-valuenow', '35');
    expect(screen.getByRole('link', { name: /下载 1/ })).toHaveAttribute(
      'href',
      '/downloads/detail?jobId=recent-1',
    );
    expect(document.querySelectorAll('time')).toHaveLength(4);
    expect(screen.queryByText(/1080P MP4/)).toBeNull();
  });
});
