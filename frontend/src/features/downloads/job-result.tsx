'use client';

import dynamic from 'next/dynamic';
import { useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { type Job, validFile } from './contract';
import { CopyValue } from './copy-value';
import { SaveFile, deliveryMessages, type Delivery } from './save-file';

const StatusMark = dynamic(
  () =>
    import('@/components/react-bits/StatusMark').catch(() => ({
      default: () => null,
    })),
  { ssr: false },
);

const states = {
  queued: {
    title: '排队中',
    icon: 'pending',
    text: '请保留任务编号，稍后可凭编号查询进度。',
  },
  running: {
    title: '正在处理',
    icon: 'running',
    text: '正在准备视频。你可以复制任务编号，稍后回来查询。',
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

function Row({
  label,
  children,
  stacked = false,
}: {
  label: string;
  children: ReactNode;
  stacked?: boolean;
}) {
  return (
    <div
      className={cn(
        'grid min-h-13 grid-cols-[148px_minmax(0,1fr)] items-center border-t py-2',
        stacked
          ? 'max-sm:grid-cols-1 max-sm:gap-1 max-sm:py-3'
          : 'max-sm:grid-cols-[92px_minmax(0,1fr)]',
      )}
    >
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 font-mono text-sm">{children}</dd>
    </div>
  );
}

interface ResultProps {
  job: Job;
  stale: boolean;
  reading: boolean;
  onRefresh: () => void;
  onExit: () => void;
}

export function JobResult({
  job,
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
    <dl className="min-w-0">
      <Row label="任务编号" stacked>
        <CopyValue label="任务编号" value={job.id} />
      </Row>
      {file && (
        <>
          <Row label="视频规格">
            {file.width} × {file.height}
            {job.fps && Number.isFinite(job.fps) && job.fps > 0
              ? ' · ' + Number(job.fps.toFixed(2)) + ' fps'
              : null}
          </Row>
          <Row label="时长">{fileDuration(file.duration)}</Row>
          <Row label="文件大小">{fileSize(file.size)}</Row>
          <Row label="SHA-256" stacked>
            <CopyValue label="SHA-256" value={file.sha256} />
          </Row>
        </>
      )}
    </dl>
  );
  return (
    <section className="flex flex-col gap-6" aria-label="任务结果">
      <Separator />
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-5 gap-y-7 pt-2 max-sm:flex max-sm:flex-col">
        <div className="flex flex-col gap-2.5" role="status" aria-atomic="true">
          <h2 className="flex items-center gap-3 text-xl font-semibold">
            <span
              className="flex size-5 shrink-0 items-center"
              aria-hidden="true"
            >
              <StatusMark
                status={state.icon}
                label={null}
                strike={false}
                size={20}
                color={
                  job.status === 'queued'
                    ? 'var(--muted-foreground)'
                    : 'var(--signal)'
                }
                doneColor="var(--success)"
                errorColor="var(--destructive)"
              />
            </span>
            {stale ? '上次状态 · ' : ''}
            {problemReading ? '任务已完成' : state.title}
          </h2>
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
        <div className="col-span-2 min-w-0 w-full">{details}</div>
      </div>
    </section>
  );
}
