'use client';

import Link from 'next/link';
import {
  ArrowRight,
  CircleAlert,
  FileCheck2,
  Inbox,
  ListChecks,
  Search,
  ShieldCheck,
  Upload,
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
import { cn } from '@/lib/utils';
import { DownloadForm } from './download-form';
import { JobResult } from './job-result';
import { TaskMark } from './task-mark';
import { useDownload } from './use-download';

export type WorkspaceView = 'focus' | 'tools';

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
  view: WorkspaceView;
  onExit: () => void;
  onLookup: () => void;
}

function tabHref(tab: 'lookup' | 'import', view: WorkspaceView) {
  return view === 'tools'
    ? `/workspace?tab=${tab}&view=tools`
    : `/workspace?tab=${tab}`;
}

function EmptyTask({
  lookup,
  view,
  onLookup,
}: Pick<PanelProps, 'lookup' | 'view' | 'onLookup'>) {
  return (
    <Empty className="min-h-48 px-0 pt-5 pb-7 max-sm:min-h-40">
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
              href={tabHref('lookup', view)}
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

function MinimalEmptyHint({
  lookup,
  view,
  onLookup,
}: Pick<PanelProps, 'lookup' | 'view' | 'onLookup'>) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-xs text-muted-foreground">
      <span>{lookup ? '等待查询' : '暂无下载任务'}</span>
      <span aria-hidden="true">·</span>
      {lookup ? (
        <span>任务编号可在新建下载的回执中复制</span>
      ) : (
        <Link
          href={tabHref('lookup', view)}
          replace
          scroll={false}
          prefetch={false}
          onNavigate={onLookup}
          className="inline-flex min-h-11 items-center gap-1 font-medium text-foreground underline-offset-4 hover:underline"
        >
          按编号查询
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

function ToolShortcuts({
  lookup,
  allowImport,
  view,
  onLookup,
}: Pick<PanelProps, 'lookup' | 'allowImport' | 'view' | 'onLookup'>) {
  return (
    <aside aria-label="快捷工具" className="flex flex-col gap-3">
      <Card className="gap-0 rounded-xl py-0 shadow-none">
        <CardHeader className="px-4 py-3">
          <CardTitle className="text-sm font-medium">快捷入口</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-2 p-3">
          {!lookup && (
            <Button
              asChild
              variant="ghost"
              className="h-auto min-h-11 justify-between rounded-lg px-3 py-2.5 text-left font-normal"
            >
              <Link
                href={tabHref('lookup', view)}
                replace
                scroll={false}
                prefetch={false}
                onNavigate={onLookup}
              >
                <span className="flex items-center gap-2.5">
                  <Search
                    className="size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span>
                    <span className="block text-sm font-medium">
                      按编号找回任务
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      查询状态或重新领取 MP4
                    </span>
                  </span>
                </span>
                <ArrowRight
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>
            </Button>
          )}
          {allowImport && (
            <Button
              asChild
              variant="ghost"
              className="h-auto min-h-11 justify-between rounded-lg px-3 py-2.5 text-left font-normal"
            >
              <Link
                href={tabHref('import', view)}
                replace
                scroll={false}
                prefetch={false}
              >
                <span className="flex items-center gap-2.5">
                  <Upload
                    className="size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span>
                    <span className="block text-sm font-medium">
                      导入本地视频
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      校验本人持有的 MP4 文件
                    </span>
                  </span>
                </span>
                <ArrowRight
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>
            </Button>
          )}
          <div className="rounded-lg border border-border/70 bg-muted/40 p-3">
            <div className="flex items-center gap-2 text-xs font-medium">
              <FileCheck2
                className="size-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              交付与校验边界
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              自动核对音画轨道、时长与 SHA-256 摘要，仅在完整落盘后开放保存。
            </p>
          </div>
          <div className="rounded-lg border border-border/70 bg-muted/40 p-3">
            <div className="flex items-center gap-2 text-xs font-medium">
              <ShieldCheck
                className="size-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              隐私与零落盘输入
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              链接、编号与结果均不写入浏览器本地存储，刷新后自动清空输入区。
            </p>
          </div>
        </CardContent>
      </Card>
    </aside>
  );
}

export function DownloadPanel({
  lookup,
  allowImport,
  active,
  autoRefresh,
  view,
  onExit,
  onLookup,
}: PanelProps) {
  const download = useDownload(lookup, active && autoRefresh, onExit);
  const { job, notice, busy, refresh } = download;
  const minimal = view === 'focus';
  const hasActivity = Boolean(job || busy || notice);

  const taskCard = (
    <Card
      className={cn(
        'min-w-0 gap-0 py-0 shadow-none',
        minimal ? 'rounded-2xl border-border/90' : 'rounded-xl',
      )}
    >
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
        ) : (
          !notice && (
            <EmptyTask lookup={lookup} view={view} onLookup={onLookup} />
          )
        )}
      </CardContent>
    </Card>
  );

  if (minimal) {
    return (
      <div
        data-workspace-view="focus"
        className={cn(
          'mx-auto flex w-full max-w-[700px] min-w-0 flex-1 flex-col gap-6',
          hasActivity ? 'pt-6 pb-8 max-sm:pt-4' : 'justify-center pb-10',
        )}
      >
        <DownloadForm lookup={lookup} minimal download={download} />
        {hasActivity ? (
          taskCard
        ) : (
          <MinimalEmptyHint lookup={lookup} view={view} onLookup={onLookup} />
        )}
      </div>
    );
  }

  return (
    <div
      data-workspace-view="tools"
      className="flex min-w-0 flex-col gap-6 pt-2 pb-8"
    >
      <div className="rounded-xl border border-border bg-card p-5 max-sm:p-4">
        <DownloadForm lookup={lookup} download={download} />
      </div>
      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        {taskCard}
        <ToolShortcuts
          lookup={lookup}
          allowImport={allowImport}
          view={view}
          onLookup={onLookup}
        />
      </div>
    </div>
  );
}
