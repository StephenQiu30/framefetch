'use client';

import {
  ArrowClockwise,
  DownloadSimple,
  ShieldCheck,
  X,
} from '@phosphor-icons/react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { FeedbackNotice } from '@/components/layout/feedback-notice';
import StatusMark, {
  type StatusMarkStatus,
} from '@/components/react-bits/StatusMark';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Spinner } from '@/components/ui/spinner';
import { useT } from '@/lib/i18n/i18n-provider';

import { DownloadExecutionSummary } from './download-execution-summary';
import {
  DownloadStatusCode,
  downloadFailureDetail,
  downloadRecovery,
  isActiveDownloadStatus,
  retryActionLabel,
  statusDescription,
  statusHeading,
  statusLabels,
  statusVariant,
} from './download-state-model';

type Props = {
  action: 'cancel' | 'delete' | 'download' | 'retry' | null;
  job: API.DownloadResponse;
  onCancel: () => void;
  onDownload: () => void;
  onRetry: () => void;
};

function toStatusMark(status: API.DownloadStatus): StatusMarkStatus {
  if (status === DownloadStatusCode.Succeeded) return 'done';
  if (status === DownloadStatusCode.Failed) return 'failed';
  if (status === DownloadStatusCode.Cancelled) return 'cancelled';
  if (status === DownloadStatusCode.Queued) return 'pending';
  return 'running';
}

export default function DownloadState({
  job,
  recoveryAction,
  simulated = false,
}: {
  job: API.DownloadResponse;
  recoveryAction?: ReactNode;
  simulated?: boolean;
}) {
  const t = useT();
  const failureDetail =
    job.status === DownloadStatusCode.Failed
      ? downloadFailureDetail(job)
      : undefined;
  const active = isActiveDownloadStatus(job.status);
  const complete = job.status === DownloadStatusCode.Succeeded;
  const recovery = downloadRecovery(job);

  return (
    <section
      aria-label={t('download.execution')}
      className="flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <StatusMark
            color="var(--brand)"
            doneColor="var(--success)"
            errorColor="var(--destructive)"
            label={null}
            progress={active ? job.progress / 100 : undefined}
            size={18}
            status={toStatusMark(job.status)}
          />
          <h2
            className="text-base font-medium tracking-[-0.015em] text-foreground"
            id="download-status-title"
          >
            {active
              ? t('download.progress')
              : complete && job.file_available && job.media_kind === 'video'
                ? t(simulated ? 'download.demoReady' : 'download.ready')
                : statusHeading(job)}
          </h2>
        </div>
        <Badge
          variant={
            job.status === DownloadStatusCode.Failed
              ? 'destructive'
              : complete
                ? 'success'
                : statusVariant(job.status)
          }
        >
          {simulated
            ? t(complete ? 'download.demoSucceeded' : 'download.demoRunning')
            : statusLabels[job.status]}
        </Badge>
      </div>

      {active ? (
        <div className="flex flex-col gap-3">
          <p className="font-mono text-2xl font-medium tracking-tight text-foreground tabular-nums">
            {job.progress}%
          </p>
          <Progress
            aria-label={`${t('download.progress')} ${job.progress}%`}
            value={job.progress}
          />
          <DownloadExecutionSummary job={job} />
        </div>
      ) : null}

      {complete && job.file_available ? (
        <Alert>
          <ShieldCheck aria-hidden className="text-success" />
          <AlertTitle>
            {t(simulated ? 'download.demoVerified' : 'download.verified')}
          </AlertTitle>
          <AlertDescription>
            {t(simulated ? 'download.demoNext' : 'download.save')}
          </AlertDescription>
        </Alert>
      ) : null}

      {job.status === DownloadStatusCode.Failed ? (
        <FeedbackNotice
          action={recoveryAction}
          description={
            <>
              {failureDetail ? <p>{failureDetail}</p> : null}
              <p>{statusDescription(job)}</p>
            </>
          }
          tone="error"
        />
      ) : (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {simulated
            ? t(complete ? 'download.demoLocal' : 'download.demoActive')
            : statusDescription(job)}
        </p>
      )}

      {complete && !job.file_available ? (
        <Alert>
          <AlertTitle>文件已经不在存储中</AlertTitle>
          <AlertDescription>
            {recovery === 'reimport'
              ? '记录仍会保留。请返回首页重新选择本地文件导入。'
              : '下载记录仍会保留。管理员清理文件后，你可以重新创建下载任务。'}
          </AlertDescription>
        </Alert>
      ) : null}
    </section>
  );
}

export function DownloadTaskActions({
  action,
  job,
  onDownload,
  onRetry,
}: Omit<Props, 'onCancel'>) {
  const complete = job.status === DownloadStatusCode.Succeeded;
  const recovery = downloadRecovery(job);
  return (
    <div className="grid w-full gap-2.5">
      {!complete || job.file_available ? (
        <Button
          className="w-full"
          disabled={!complete || !job.file_available || action !== null}
          onClick={onDownload}
        >
          {action === 'download' ? (
            <Spinner aria-hidden data-icon="inline-start" />
          ) : (
            <DownloadSimple data-icon="inline-start" />
          )}
          {job.media_kind === 'image_gallery'
            ? '获取图集 ZIP'
            : job.media_kind === 'video_collection'
              ? '获取视频合集 ZIP'
              : '保存到本机'}
        </Button>
      ) : null}
      {recovery === 'reimport' ? (
        <Button asChild className="w-full">
          <Link href="/">返回首页重新导入</Link>
        </Button>
      ) : null}
      {recovery === 'reparse' ? (
        <Button asChild className="w-full">
          <Link href="/">重新解析</Link>
        </Button>
      ) : null}
      {recovery === 'retry' ? (
        <Button className="w-full" disabled={action !== null} onClick={onRetry}>
          {action === 'retry' ? (
            <Spinner aria-hidden data-icon="inline-start" />
          ) : (
            <ArrowClockwise data-icon="inline-start" />
          )}
          {retryActionLabel(job.error_code)}
        </Button>
      ) : null}
    </div>
  );
}

export function DownloadCancelAction({
  action,
  job,
  onCancel,
}: Pick<Props, 'action' | 'job' | 'onCancel'>) {
  if (!isActiveDownloadStatus(job.status)) return null;
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button disabled={action !== null} variant="outline">
          {action === 'cancel' ? (
            <Spinner aria-hidden data-icon="inline-start" />
          ) : (
            <X data-icon="inline-start" />
          )}
          取消任务
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogMedia>
            <X aria-hidden />
          </AlertDialogMedia>
          <AlertDialogTitle>取消当前下载任务？</AlertDialogTitle>
          <AlertDialogDescription>
            {job.source_kind === 'browser_import'
              ? '确认后将停止当前导入。再次导入需要重新选择本地文件。'
              : '确认后将停止当前下载。取消后可在当前页面重新下载。'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>继续下载</AlertDialogCancel>
          <AlertDialogAction
            disabled={action !== null}
            onClick={onCancel}
            variant="destructive"
          >
            确认取消下载
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
