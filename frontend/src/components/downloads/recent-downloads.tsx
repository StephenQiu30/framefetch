'use client';

import { ArrowRightIcon, DownloadSimpleIcon } from '@phosphor-icons/react';
import Link from 'next/link';
import { useState } from 'react';
import {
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from '@/components/ui/item';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { useLocale } from '@/lib/i18n/i18n-provider';

const RECENT_LIMIT = 4;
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
      <Tabs value={filter} onValueChange={setFilter} className="gap-4 lg:gap-2">
        <div className="flex flex-wrap items-center gap-2 sm:gap-4">
          <h2
            id="recent-downloads-title"
            className="text-xl font-medium tracking-tight"
          >
            {en ? 'Downloads' : '下载任务'}
          </h2>
          <div className="order-last w-full sm:order-none sm:w-auto">
            {' '}
            <WorkspaceTabList label={en ? 'Download status' : '下载状态'}>
              {filters.map(([key, label]) => (
                <WorkspaceTab key={key} value={key}>
                  {label}
                </WorkspaceTab>
              ))}
            </WorkspaceTabList>
          </div>
          <Button
            asChild
            variant="ghost"
            className="ml-auto text-muted-foreground"
          >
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
              presentation="toast"
              onRetry={history.retry}
              tone="error"
              description={history.error}
              title={en ? 'Refresh failed' : '下载记录刷新失败'}
            />
          ) : null}
          {history.error && !history.data ? (
            <FeedbackNotice
              action={
                <Button onClick={history.retry} variant="ghost">
                  {en ? 'Retry' : '重新加载'}
                </Button>
              }
              description={history.error}
              title={en ? 'Could not load downloads' : '下载任务暂时无法加载'}
              tone="error"
            />
          ) : null}
          {!history.changingFilter && history.data && !items.length ? (
            <PageEmptyNotice
              compact
              action={
                status ? (
                  <Button variant="ghost" onClick={() => setFilter('recent')}>
                    {en ? 'Show recent' : '查看最近任务'}
                  </Button>
                ) : undefined
              }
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
          ) : null}
          {items.length && !history.changingFilter ? (
            <ul>
              {items.map((item) => (
                <li key={item.id} className="min-w-0">
                  <RecentDownloadItem item={item} />
                </li>
              ))}
            </ul>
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

  return (
    <Item
      asChild
      className="flex-nowrap gap-3 rounded-md px-0 py-3 sm:gap-4 lg:py-1.5 hover:bg-muted"
    >
      <Link href={`/downloads/detail?jobId=${encodeURIComponent(item.id)}`}>
        <div
          className="relative w-16 shrink-0 overflow-hidden rounded-md sm:w-18"
          data-slot="recent-download-cover"
        >
          <MediaCover
            alt={`${item.title} 媒体封面`}
            compact
            lazy
            fallback={{
              detail: item.format_name,
              eyebrow: sourceLabel,
              title: item.title,
            }}
            src={item.thumbnail_url}
          />
        </div>
        <ItemContent className="min-w-0 flex-1">
          <ItemTitle className="w-full">
            <span className="truncate">{item.title}</span>
          </ItemTitle>
          <ItemDescription className="line-clamp-1">
            {sourceLabel} ·{' '}
            <time dateTime={item.created_at}>
              {formatRelative(item.created_at)}
            </time>
          </ItemDescription>
        </ItemContent>
        <div className="flex w-24 shrink-0 flex-col items-end gap-2 sm:w-40">
          <Badge variant={statusVariant(item.status)}>
            {downloadStatusLabels[item.status]}
            {active ? ` ${item.progress}%` : ''}
          </Badge>
          {active && (
            <Progress
              className="h-1 w-full"
              aria-label={`${item.title} 下载进度`}
              value={item.progress}
            />
          )}
        </div>
        <ArrowRightIcon
          aria-hidden
          className="hidden text-muted-foreground sm:block"
        />
      </Link>
    </Item>
  );
}

function RecentLoading() {
  return (
    <>
      <span className="sr-only" role="status">
        正在加载最近下载
      </span>
      <div aria-hidden>
        {['first', 'second', 'third', 'fourth'].map((key) => (
          <Item
            className="flex-nowrap gap-3 rounded-md px-0 py-3 sm:gap-4 lg:py-1.5 hover:bg-muted"
            key={key}
          >
            <Skeleton className="aspect-video w-24" />
            <ItemContent className="min-w-0 flex-1">
              <Skeleton className="aspect-[12/1] w-2/3" />
              <Skeleton className="aspect-[12/1] w-1/2" />
            </ItemContent>
          </Item>
        ))}
      </div>
    </>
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
