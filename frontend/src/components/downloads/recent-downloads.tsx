'use client';

import { ArrowRightIcon, DownloadSimpleIcon } from '@phosphor-icons/react';
import Link from 'next/link';
import { useState } from 'react';
import {
  DownloadStatusCode,
  displaySourceLabel,
  downloadStatusLabels,
  isActiveDownloadStatus,
  statusVariant,
} from '@/components/downloads/download-state-model';
import { useDownloadHistory } from '@/components/downloads/use-download-history';
import { FeedbackNotice } from '@/components/layout/feedback-notice';
import { PageEmptyNotice } from '@/components/layout/page-empty-notice';
import {
  WorkspaceTab,
  WorkspaceTabList,
} from '@/components/layout/workspace-card';
import MediaCover from '@/components/media/media-cover';
import StatusMark, {
  type StatusMarkStatus,
} from '@/components/react-bits/StatusMark';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { useLocale } from '@/lib/i18n/i18n-provider';

const RECENT_LIMIT = 4;

function toStatusMark(status: API.DownloadStatus): StatusMarkStatus {
  if (status === DownloadStatusCode.Succeeded) return 'done';
  if (status === DownloadStatusCode.Failed) return 'failed';
  if (status === DownloadStatusCode.Cancelled) return 'cancelled';
  if (status === DownloadStatusCode.Queued) return 'pending';
  return 'running';
}

export function RecentDownloads() {
  const en = useLocale() === 'en-US';
  const [filter, setFilter] = useState('recent');
  const status =
    filter === 'failed' || filter === 'succeeded' ? filter : undefined;
  const history = useDownloadHistory({
    page: 1,
    page_size: RECENT_LIMIT,
    status,
  });
  const items = history.data?.items ?? [];
  const filters = [
    ['recent', en ? 'Recent' : '最近'],
    ['succeeded', en ? 'Completed' : '已完成'],
    ['failed', en ? 'Failed' : '失败'],
  ] as const;

  return (
    <section
      aria-busy={history.refreshing || history.loading}
      aria-labelledby="recent-downloads-title"
      className="min-w-0"
    >
      <Tabs className="gap-4" onValueChange={setFilter} value={filter}>
        <div className="flex flex-wrap items-center gap-3 sm:gap-4">
          <h2
            className="type-page-title text-foreground"
            id="recent-downloads-title"
          >
            {en ? 'Downloads' : '下载任务'}
          </h2>
          <div className="order-last w-full sm:order-none sm:w-auto">
            <WorkspaceTabList label={en ? 'Download status' : '下载状态'}>
              {filters.map(([key, label]) => (
                <WorkspaceTab key={key} value={key}>
                  {label}
                </WorkspaceTab>
              ))}
            </WorkspaceTabList>
          </div>
          <Button asChild className="ml-auto" size="sm" variant="ghost">
            <Link href="/history">
              {en ? 'View all' : '全部记录'}
              <ArrowRightIcon aria-hidden data-icon="inline-end" />
            </Link>
          </Button>
        </div>

        <TabsContent value={filter}>
          {history.loading || history.changingFilter ? <RecentLoading /> : null}
          {history.error && history.data ? (
            <FeedbackNotice
              description={history.error}
              onRetry={history.retry}
              presentation="toast"
              title={en ? 'Refresh failed' : '下载记录刷新失败'}
              tone="error"
            />
          ) : null}
          {history.error && !history.data ? (
            <FeedbackNotice
              action={
                <Button onClick={history.retry} size="sm" variant="secondary">
                  {en ? 'Retry' : '重新加载'}
                </Button>
              }
              description={history.error}
              title={en ? 'Could not load downloads' : '下载任务暂时无法加载'}
              tone="error"
            />
          ) : null}
          {!history.changingFilter && history.data && !items.length ? (
            <Card className="p-6">
              <PageEmptyNotice
                action={
                  status ? (
                    <Button
                      onClick={() => setFilter('recent')}
                      size="sm"
                      variant="secondary"
                    >
                      {en ? 'Show recent' : '查看最近任务'}
                    </Button>
                  ) : undefined
                }
                compact
                icon={<DownloadSimpleIcon aria-hidden />}
                title={
                  status
                    ? en
                      ? 'No matching downloads'
                      : '暂无匹配任务'
                    : en
                      ? 'No downloads yet'
                      : '暂无下载任务'
                }
              />
            </Card>
          ) : null}
          {items.length && !history.changingFilter ? (
            <Card className="gap-0 overflow-hidden py-0">
              <ul className="divide-y divide-border/80">
                {items.map((item) => (
                  <li className="min-w-0" key={item.id}>
                    <RecentDownloadItem item={item} />
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </TabsContent>
      </Tabs>
    </section>
  );
}

function RecentDownloadItem({
  item,
}: {
  item: API.DownloadHistoryItemResponse;
}) {
  const active = isActiveDownloadStatus(item.status);
  const sourceLabel = displaySourceLabel(item);
  const markStatus = toStatusMark(item.status);

  return (
    <Link
      className="focus-ring group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/50 sm:gap-4"
      href={`/downloads/detail?jobId=${encodeURIComponent(item.id)}`}
    >
      <div
        className="relative w-16 shrink-0 overflow-hidden rounded-md border border-border sm:w-20"
        data-slot="recent-download-cover"
      >
        <MediaCover
          alt={`${item.title} 媒体封面`}
          compact
          fallback={{
            detail: item.format_name,
            eyebrow: sourceLabel,
            title: item.title,
          }}
          lazy
          src={item.thumbnail_url}
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-sm font-medium text-foreground">
          {item.title}
        </span>
        <span className="truncate text-xs text-muted-foreground">
          {sourceLabel} ·{' '}
          <time dateTime={item.created_at}>
            {formatRelative(item.created_at)}
          </time>
        </span>
      </div>

      <div className="flex w-28 shrink-0 flex-col items-end gap-1.5 sm:w-40">
        <div className="flex items-center gap-2">
          <StatusMark
            color="var(--brand)"
            doneColor="var(--success)"
            errorColor="var(--destructive)"
            label={null}
            progress={active ? item.progress / 100 : undefined}
            size={14}
            status={markStatus}
          />
          <Badge variant={statusVariant(item.status)}>
            {downloadStatusLabels[item.status]}
            {active ? ` ${item.progress}%` : ''}
          </Badge>
        </div>
        {active ? (
          <Progress
            aria-label={`${item.title} 下载进度`}
            className="h-1 w-full"
            value={item.progress}
          />
        ) : null}
      </div>

      <ArrowRightIcon
        aria-hidden
        className="hidden size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground sm:block"
      />
    </Link>
  );
}

function RecentLoading() {
  return (
    <Card className="gap-0 overflow-hidden py-0">
      <span className="sr-only" role="status">
        正在加载最近下载
      </span>
      <div aria-hidden className="divide-y divide-border/80">
        {['first', 'second', 'third', 'fourth'].map((key) => (
          <div className="flex items-center gap-4 px-4 py-3" key={key}>
            <Skeleton className="aspect-video w-20 rounded-md" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
        ))}
      </div>
    </Card>
  );
}

const relativeFormatter = new Intl.RelativeTimeFormat('zh-CN', {
  numeric: 'auto',
});
const dayFormatter = new Intl.DateTimeFormat('zh-CN', {
  month: 'short',
  day: 'numeric',
});

function formatRelative(value: string) {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return relativeFormatter.format(-minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (hours < 24) return relativeFormatter.format(-hours, 'hour');
  if (hours < 48) return '昨天';
  return dayFormatter.format(new Date(value));
}
