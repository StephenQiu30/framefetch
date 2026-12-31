'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CircleAlert, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fileDuration, fileSize } from '@/lib/media';
import { cn } from '@/lib/utils';
import { type Job, validFile } from './contract';
import { recovery } from './recovery';
import { CopyValue } from './copy-value';
import {
  SaveFile,
  deliveryMessages,
  type Delivery,
} from '@/components/save-file';
import { TaskMark } from './task-mark';

const states = {
  queued: {
    title: '排队中',
    icon: 'pending',
    text: '请保留任务编号，稍后可凭编号查询进度。',
  },
  running: {
    title: '正在处理',
    icon: 'running',
    text: '复制任务编号，稍后可以回来查询。',
  },
  completed: {
    title: '文件已就绪',
    icon: 'done',
    text: deliveryMessages.idle,
  },
  failed: {
    title: '未能完成下载',
    icon: 'failed',
    text: '请确认视频公开可访问，并检查链接是否指向单条视频。',
  },
} as const;

function Identifier({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid items-center border-t py-2 max-sm:pt-3 sm:grid-cols-[136px_minmax(0,1fr)]">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0">
        <CopyValue label={label} value={value} />
      </dd>
    </div>
  );
}

interface ResultProps {
  job: Job;
  takeAutoSave: () => boolean;
  allowImport: boolean;
  active: boolean;
  stale: boolean;
  reading: boolean;
  onRefresh: () => void;
  onExit: () => void;
}

export function JobResult({
  job,
  takeAutoSave,
  allowImport,
  active,
  stale,
  reading,
  onRefresh,
  onExit,
}: ResultProps) {
  const [delivery, setDelivery] = useState<Delivery>('idle');
  const state = states[job.status];
  const file =
    job.status === 'completed' && validFile(job.result) ? job.result : null;
  const problemReading =
    file && delivery !== 'idle' && delivery !== 'requested';
  const failure = recovery(job);
  const message = file
    ? deliveryMessages[delivery]
    : (failure?.message ?? state.text);
  const details = (
    <>
      <dl>
        <Identifier label="任务编号" value={job.id} />
      </dl>
      {file && (
        <>
          <dl className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 border-t py-4 sm:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-1.5">
              <dt className="text-sm text-muted-foreground">视频规格</dt>
              <dd className="font-mono text-sm tabular-nums max-sm:text-xs">
                {file.width} × {file.height}
                {job.fps && Number.isFinite(job.fps) && job.fps > 0
                  ? ' · ' + Number(job.fps.toFixed(2)) + ' fps'
                  : null}
              </dd>
            </div>
            <div className="flex flex-col gap-1.5">
              <dt className="text-sm text-muted-foreground">时长</dt>
              <dd className="font-mono text-sm tabular-nums max-sm:text-xs">
                {fileDuration(file.duration)}
              </dd>
            </div>
            <div className="flex flex-col gap-1.5">
              <dt className="text-sm text-muted-foreground">文件大小</dt>
              <dd className="font-mono text-sm tabular-nums max-sm:text-xs">
                {fileSize(file.size)}
              </dd>
            </div>
          </dl>
          <dl>
            <Identifier label="SHA-256" value={file.sha256} />
          </dl>
        </>
      )}
    </>
  );
  return (
    <section aria-label="任务结果">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-5 gap-y-5 max-sm:flex max-sm:flex-col max-sm:gap-y-4">
        <div className="flex flex-col gap-1.5" role="status" aria-atomic="true">
          <h3 className="flex items-center gap-2 text-lg font-semibold">
            {stale ? (
              <CircleAlert aria-hidden="true" className="size-5 text-caution" />
            ) : (
              active && <TaskMark status={state.icon} />
            )}
            {stale ? '上次状态 · ' : ''}
            {problemReading ? '任务已完成' : state.title}
          </h3>
          {!stale && failure?.cause && (
            <p className="text-sm font-medium">{failure.cause}</p>
          )}
          {!stale && (
            <p
              className={
                problemReading
                  ? 'text-sm leading-relaxed text-caution'
                  : 'text-sm leading-relaxed text-muted-foreground'
              }
            >
              {message}
            </p>
          )}
        </div>
        <div
          className={cn(
            'max-sm:w-full empty:hidden',
            !file && 'max-sm:order-last',
          )}
        >
          {file && !stale ? (
            <SaveFile
              src={'/api/downloads/' + job.id + '/file'}
              delivery={delivery}
              takeAutoSave={takeAutoSave}
              setDelivery={setDelivery}
              refreshing={reading}
              onRefresh={onRefresh}
              onExit={onExit}
            />
          ) : !stale &&
            failure &&
            allowImport &&
            job.error !== 'content_protected' ? (
            <Button
              asChild
              variant="outline"
              size="action"
              className="max-sm:w-full"
            >
              <Link
                href="/workspace?tab=import"
                replace
                scroll={false}
                prefetch={false}
              >
                导入已有 MP4
              </Link>
            </Button>
          ) : (
            (stale || job.status !== 'failed') && (
              <Button
                size="action"
                variant="secondary"
                className="max-sm:w-full"
                disabled={reading}
                onClick={onRefresh}
              >
                刷新状态
                <RefreshCw data-icon="inline-end" />
              </Button>
            )
          )}
        </div>
        <div className="col-span-2 w-full min-w-0">{details}</div>
      </div>
    </section>
  );
}
