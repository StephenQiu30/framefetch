'use client';

import { useState } from 'react';
import { CircleAlert, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { type Job, validFile } from './contract';
import { CopyValue } from './copy-value';
import { SaveFile, deliveryMessages, type Delivery } from './save-file';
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

function problem(reason?: string | null) {
  switch (reason) {
    case 'storage_failed':
      return '存储暂时不可用，请稍后再试。';
    case 'expired':
    case 'media_interrupted':
      return '视频处理超时，请稍后再试。';
    case 'rate_limited':
      return '来源暂时限制了访问，请稍后再试。';
    case 'content_unavailable':
    case 'invalid_source':
      return '无法访问这条视频，请检查链接和公开范围。';
    case 'too_large':
      return '视频超过文件大小限制，请选择较小的文件。';
    case 'format_unavailable':
    case 'context_changed':
      return '视频规格已变更或无法获取，请检查原视频。';
    case 'address_expired':
      return '视频地址已失效，请重新获取公开链接。';
    case 'incomplete':
    case 'missing_track':
    case 'duration_mismatch':
    case 'timeline_mismatch':
    case 'invalid_media':
    case 'object_mismatch':
      return '无法确认文件完整性，未开放领取。';
    default:
      return states.failed.text;
  }
}

export function fileDuration(seconds: number) {
  const total = Math.floor(seconds);
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

export function fileSize(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const unit = Math.min(
    units.length - 1,
    Math.max(0, Math.floor(Math.log10(bytes) / 3)),
  );
  return (
    Number((bytes / 1000 ** unit).toFixed(unit === 0 ? 0 : 1)) +
    ' ' +
    units[unit]
  );
}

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
  active: boolean;
  stale: boolean;
  reading: boolean;
  onRefresh: () => void;
  onExit: () => void;
}

export function JobResult({
  job,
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
  const message = file
    ? deliveryMessages[delivery]
    : job.status === 'failed'
      ? problem(job.error)
      : state.text;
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
              id={job.id}
              delivery={delivery}
              setDelivery={setDelivery}
              refreshing={reading}
              onRefresh={onRefresh}
              onExit={onExit}
            />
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
