'use client';

import { createPortal } from 'react-dom';
import { CircleAlert, ListChecks } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { DownloadForm } from './download-form';
import { JobResult } from './job-result';
import { TaskMark } from './task-mark';
import type { useDownload } from './use-download';

const notices = {
  unknown: {
    title: '受理结果待确认',
    text: '尚未确认是否受理，请勿重复提交。已有编号可在「查询任务」中查看。',
  },
  offline: {
    title: '进度更新失败',
    text: '暂时无法查询，状态可能已过期，请检查连接后刷新进度。',
  },
  missing: {
    title: '未找到任务',
    text: '请在「查询任务」中核对原任务编号。',
  },
};

interface PanelProps {
  active: boolean;
  allowImport: boolean;
  download: ReturnType<typeof useDownload>;
  recent: React.ReactNode;
  lookup: boolean;

  onExit: () => void;
  footer: HTMLElement | null;
}

export function DownloadPanel({
  lookup,
  allowImport,
  active,
  download,
  recent,
  onExit,
  footer,
}: PanelProps) {
  const { job, notice, busy, refresh } = download;

  const hasActivity = Boolean(job || busy || notice);

  const taskCard = (
    <Card className="mx-auto w-full max-w-[720px] min-w-0 gap-0 py-0 ring-0 shadow-none">
      <CardHeader className="items-center px-4 py-3 sm:px-5 sm:py-3.5">
        <CardTitle className="text-sm font-medium">
          <h2 className="flex items-center gap-2">
            <ListChecks
              aria-hidden="true"
              className="size-4 text-muted-foreground"
            />
            {lookup ? '查询结果' : '当前任务'}
          </h2>
        </CardTitle>
      </CardHeader>

      <CardContent className="flex min-w-0 flex-col gap-4 px-4 pt-4 pb-2 sm:px-5 sm:pt-5 sm:pb-3">
        {notice && (
          <Alert>
            <CircleAlert />
            <AlertTitle>{notices[notice].title}</AlertTitle>
            <AlertDescription>{notices[notice].text}</AlertDescription>
          </Alert>
        )}
        {job ? (
          <JobResult
            key={job.id}
            job={job}
            takeAutoSave={download.takeAutoSave}
            allowImport={allowImport}
            active={active}
            stale={notice === 'offline'}
            reading={!!busy}
            onRefresh={refresh}
            onExit={onExit}
          />
        ) : busy ? (
          <div
            role="status"
            className="flex min-h-36 items-center justify-center gap-2 text-muted-foreground"
          >
            {active && <TaskMark status="running" />}
            {busy === 'submit' ? '正在等待受理回执…' : '正在读取任务…'}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );

  return (
    <div
      className={cn(
        'mx-auto flex w-full max-w-[960px] min-w-0 flex-1 flex-col gap-6',
        !hasActivity &&
          'pt-[max(0px,calc(40dvh-155px))] max-sm:pt-[max(0px,calc(40dvh-165px))]',
      )}
    >
      <DownloadForm lookup={lookup} download={download} />
      {hasActivity && taskCard}
      {recent}
      {active &&
        footer &&
        job &&
        createPortal(
          <span>
            上次更新{' '}
            <time
              className="tabular-nums"
              dateTime={job.checkedAt.toISOString()}
            >
              {job.checkedAt.toLocaleTimeString('zh-CN', { hour12: false })}
            </time>
          </span>,
          footer,
        )}
    </div>
  );
}
