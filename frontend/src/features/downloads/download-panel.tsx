'use client';

import Link from 'next/link';
import {
  ArrowRight,
  CircleAlert,
  Inbox,
  ListChecks,
  Search,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Separator } from '@/components/ui/separator';
import { DownloadForm } from './download-form';
import { JobResult } from './job-result';
import { TaskMark } from './task-mark';
import { useDownload } from './use-download';

const notices = {
  unknown: {
    title: '受理结果待确认',
    text: '尚未确认是否受理，请勿重复提交。已有编号可在「查询任务」中查看。',
  },
  offline: {
    title: '查询中断',
    text: '暂时无法查询，状态可能已过期。请检查连接后重试。',
  },
  missing: {
    title: '未找到任务',
    text: '请在「查询任务」中核对原任务编号。',
  },
};

interface PanelProps {
  active: boolean;
  allowImport: boolean;
  autoRefresh: boolean;
  lookup: boolean;
  onExit: () => void;
  onLookup: () => void;
}

function EmptyTask({
  lookup,
  onLookup,
}: Pick<PanelProps, 'lookup' | 'onLookup'>) {
  return (
    <Empty className="min-h-52 px-0 pt-5 pb-7 max-sm:min-h-44">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          {lookup ? <Search /> : <Inbox />}
        </EmptyMedia>
        <EmptyTitle>{lookup ? '等待查询' : '暂无下载任务'}</EmptyTitle>
        <EmptyDescription>
          {lookup
            ? '任务编号可在新建下载的回执中复制。'
            : '提交链接后，可在这里查看进度和保存文件。'}
        </EmptyDescription>
      </EmptyHeader>
      {!lookup && (
        <EmptyContent>
          <Button asChild variant="outline" size="lg" className="max-sm:h-11">
            <Link
              href="/workspace?tab=lookup"
              replace
              scroll={false}
              prefetch={false}
              onNavigate={onLookup}
            >
              按编号查询 <ArrowRight data-icon="inline-end" />
            </Link>
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}

export function DownloadPanel({
  lookup,
  allowImport,
  active,
  autoRefresh,
  onExit,
  onLookup,
}: PanelProps) {
  const download = useDownload(lookup, active && autoRefresh, onExit);
  const { job, notice, busy, refresh } = download;
  return (
    <div className="flex min-w-0 flex-col gap-8 max-sm:gap-6">
      <DownloadForm lookup={lookup} download={download} />
      <Card className="min-w-0 gap-0 py-0">
        <CardHeader className="items-center px-4 py-3 sm:px-6 sm:py-4">
          <CardTitle>
            <h2 className="flex items-center gap-2">
              <ListChecks
                aria-hidden="true"
                className="size-4 text-muted-foreground"
              />
              {lookup ? '查询结果' : '当前任务'}
            </h2>
          </CardTitle>
          {job && (
            <CardAction className="self-center">
              <span className="text-xs text-muted-foreground">
                上次更新{' '}
                <time
                  dateTime={job.checkedAt.toISOString()}
                  className="font-mono"
                >
                  {job.checkedAt.toLocaleTimeString('zh-CN', { hour12: false })}
                </time>
              </span>
            </CardAction>
          )}
        </CardHeader>
        <Separator />
        <CardContent className="flex min-w-0 flex-col gap-4 px-4 pt-4 pb-2 sm:px-6 sm:pt-5 sm:pb-3">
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
              className="flex min-h-44 items-center justify-center gap-2 text-muted-foreground"
            >
              {active && <TaskMark status="running" />}
              {busy === 'submit' ? '正在等待受理回执…' : '正在读取任务…'}
            </div>
          ) : (
            !notice && <EmptyTask lookup={lookup} onLookup={onLookup} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
