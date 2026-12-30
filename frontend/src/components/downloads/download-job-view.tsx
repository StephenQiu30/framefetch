'use client';

import { DotsThreeIcon, Robot, TrashIcon } from '@phosphor-icons/react';
import type { MediaPlayerInstance } from '@vidstack/react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { DownloadDeleteDialog } from '@/components/downloads/download-delete-dialog';
import DownloadState, {
  DownloadCancelAction,
  DownloadTaskActions,
} from '@/components/downloads/download-state';
import {
  DownloadStatusCode,
  downloadStatusLabels,
  isTerminalDownloadStatus,
  statusVariant,
} from '@/components/downloads/download-state-model';
import { useDownloadJob } from '@/components/downloads/use-download-job';
import { DeferredContent } from '@/components/layout/deferred-content';
import { FeedbackNotice } from '@/components/layout/feedback-notice';
import { markNavigationPush } from '@/components/layout/navigation-state';
import { PageEmptyNotice } from '@/components/layout/page-empty-notice';
import { PageErrorNotice } from '@/components/layout/page-error-notice';
import { PageHeader } from '@/components/layout/page-header';
import { PageNavigation } from '@/components/layout/page-navigation';
import MediaCover from '@/components/media/media-cover';
import {
  MediaResult,
  MediaResultSkeleton,
} from '@/components/media/media-result';
import { AspectRatio } from '@/components/ui/aspect-ratio';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FieldDescription } from '@/components/ui/field';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDuration } from '@/lib/format';
import { audioCodecLabel } from '@/lib/media-format';
import { TaskSocketStatusCode } from '@/lib/task-socket';

const DownloadVideoPreview = dynamic(
  () => import('@/components/downloads/download-video-preview'),
  {
    ssr: false,
    loading: () => (
      <AspectRatio ratio={16 / 9}>
        <Skeleton
          aria-label="正在准备视频预览"
          className="size-full"
          role="status"
        />
      </AspectRatio>
    ),
  },
);
const WatermarkPanel = dynamic(
  () => import('@/components/downloads/watermark-panel'),
);
const AnalysisPanel = dynamic(
  () => import('@/components/analysis/analysis-panel'),
  {
    loading: () => (
      <Skeleton
        aria-label="正在准备分析面板"
        className="aspect-video w-full"
        role="status"
      />
    ),
  },
);

export default function DownloadJobView({
  jobId,
  analysisId,
  initialTimeMs,
  pollIntervalMs = 1500,
}: {
  jobId: string;
  analysisId?: string;
  initialTimeMs?: number;
  pollIntervalMs?: number;
}) {
  const router = useRouter();
  const playerRef = useRef<MediaPlayerInstance>(null);
  const [filename, setFilename] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const [previewReady, setPreviewReady] = useState(false);
  const state = useDownloadJob(jobId, pollIntervalMs);
  const format = state.job?.format ?? undefined;
  const gallery = state.job?.media_kind === 'image_gallery';
  const collection = state.job?.media_kind === 'video_collection';
  const platform =
    state.job?.execution_context?.provider_key === 'wechat_channels'
      ? '微信视频号'
      : null;
  const sourceLabel = platform ?? state.job?.source_label ?? null;
  const title = state.job?.title ?? sourceLabel ?? '媒体下载任务';
  const thumbnail = state.job?.thumbnail_url ?? null;
  const extractor = platform ?? state.job?.extractor_key ?? null;
  const duration = state.job?.duration_seconds ?? undefined;

  const selectTime = useCallback((milliseconds: number) => {
    const player = playerRef.current;
    if (!player?.state.canPlay || !Number.isFinite(milliseconds)) return;
    const seconds = Math.max(0, milliseconds / 1000);
    player.currentTime = Number.isFinite(player.state.duration)
      ? Math.min(seconds, Math.max(0, player.state.duration - 0.01))
      : seconds;
    player.el?.scrollIntoView({ block: 'center', behavior: 'instant' });
    player.el?.focus({ preventScroll: true });
  }, []);

  const lastSeek = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (initialTimeMs === undefined) {
      lastSeek.current = undefined;
      return;
    }
    if (!previewReady || lastSeek.current === initialTimeMs) return;
    lastSeek.current = initialTimeMs;
    selectTime(initialTimeMs);
  }, [initialTimeMs, previewReady, selectTime]);

  async function retry() {
    const retried = await state.retry();
    if (!retried) return;
    const target = `/downloads/detail?jobId=${encodeURIComponent(retried.id)}`;
    markNavigationPush(target);
    router.push(target);
  }

  async function remove() {
    if (!(await state.remove())) return;
    router.replace('/history');
  }

  if (state.removed) {
    return (
      <div className="tool-detail">
        <PageNavigation fallbackHref="/history" />
        <Card className="p-6">
          <PageEmptyNotice
            action={
              <Button asChild variant="secondary">
                <Link href="/history">返回下载记录</Link>
              </Button>
            }
            description="请返回下载记录查看其他任务。"
            title="下载任务已删除"
            titleAs="h1"
          />
        </Card>
      </div>
    );
  }

  if (state.loading && !state.job) return <DownloadJobSkeleton />;

  return (
    <div className="tool-detail">
      <PageNavigation fallbackHref="/history" />
      {state.error && !state.job ? (
        <PageErrorNotice
          message={state.error}
          onRetry={state.errorKind === 'load' ? state.refresh : undefined}
          retryLabel="重新加载"
          title={errorTitle(state.errorKind)}
        />
      ) : null}
      {state.job ? (
        <div className="flex flex-col gap-6">
          <MediaResult data-slot="download-job-layout">
            <section
              aria-label="媒体信息"
              className="flex min-w-0 flex-col gap-5"
            >
              <PageHeader title={title} />
              <div
                className="relative mx-auto w-full max-w-4xl overflow-hidden rounded-xl border border-border bg-surface shadow-xs"
                data-slot="media-result-frame"
              >
                {state.job.status === DownloadStatusCode.Succeeded &&
                state.job.file_available &&
                !gallery &&
                !collection ? (
                  <DownloadVideoPreview
                    container={
                      format?.container_preference === 'mp4' ||
                      format?.container_preference === 'webm'
                        ? format.container_preference
                        : undefined
                    }
                    downloadId={state.job.id}
                    key={state.job.id}
                    onFilenameChange={setFilename}
                    onReadyChange={setPreviewReady}
                    playerRef={playerRef}
                    poster={thumbnail}
                    title={title}
                  />
                ) : (
                  <>
                    <MediaCover
                      alt={`${title}媒体封面`}
                      fallback={{
                        detail: formatLabel(
                          format,
                          duration,
                          state.job.media_kind,
                          state.job.asset_count,
                        ),
                        eyebrow: sourceLabel ?? extractor,
                        title,
                      }}
                      pending={!isTerminalDownloadStatus(state.job.status)}
                      priority
                      src={thumbnail}
                    />
                    <Badge
                      className="absolute left-3 top-3"
                      variant={
                        state.job.status === DownloadStatusCode.Failed
                          ? 'destructive'
                          : statusVariant(state.job.status)
                      }
                    >
                      {downloadStatusLabels[state.job.status]}
                      {!isTerminalDownloadStatus(state.job.status)
                        ? ` ${state.job.progress}%`
                        : ''}
                    </Badge>
                    {!isTerminalDownloadStatus(state.job.status) ? (
                      <Progress
                        aria-label="封面下载进度"
                        className="absolute inset-x-0 bottom-0 rounded-none"
                        value={state.job.progress}
                      />
                    ) : null}
                  </>
                )}
              </div>

              {!isTerminalDownloadStatus(state.job.status) &&
              !gallery &&
              !collection ? (
                <FieldDescription>下载完成后可在这里播放</FieldDescription>
              ) : null}

              <div className="flex flex-wrap items-center gap-2.5">
                {sourceLabel || extractor ? (
                  <Badge variant="brand">{sourceLabel ?? extractor}</Badge>
                ) : null}
                <FieldDescription>
                  {state.job.source_kind === 'browser_import'
                    ? '用户提供的文件'
                    : '内容范围以解析结果为准'}
                </FieldDescription>
              </div>

              <dl
                aria-label="媒体规格"
                className="grid grid-cols-2 gap-3 sm:grid-cols-4"
              >
                {duration && duration > 0 ? (
                  <FileMetadata
                    label={platform ? '文件时长' : '时长'}
                    value={formatDuration(duration)}
                  />
                ) : null}
                {format ? (
                  <FileMetadata label="画质" value={`${format.height}P`} />
                ) : null}
                {gallery || collection || format ? (
                  <FileMetadata
                    label="格式"
                    value={
                      gallery || collection
                        ? 'ZIP'
                        : (format?.container_preference.toUpperCase() ?? '')
                    }
                  />
                ) : null}
                {sourceLabel || extractor ? (
                  <FileMetadata
                    label="来源"
                    value={sourceLabel ?? extractor ?? ''}
                  />
                ) : null}
              </dl>
            </section>

            <section
              aria-label="文件信息与操作"
              className="flex min-h-0 flex-col"
            >
              <Card>
                <CardContent
                  className="flex flex-col gap-5"
                  data-slot="download-status-panel"
                >
                  {state.retryTarget && state.retryTarget !== jobId ? (
                    <NewDownloadToast jobId={state.retryTarget} />
                  ) : null}
                  {state.error ? (
                    <FeedbackNotice
                      description={state.error}
                      onRetry={
                        state.errorKind === 'sync' ? state.refresh : undefined
                      }
                      presentation="toast"
                      title={errorTitle(state.errorKind)}
                      tone="error"
                    />
                  ) : null}

                  <DownloadState
                    job={state.job}
                    recoveryAction={
                      state.job.status === DownloadStatusCode.Failed ? (
                        <DownloadTaskActions
                          action={state.action}
                          job={state.job}
                          onDownload={state.download}
                          onRetry={() => void retry()}
                        />
                      ) : undefined
                    }
                  />

                  {state.job.status === DownloadStatusCode.Succeeded &&
                  state.job.file_available ? (
                    <>
                      <Separator />
                      <dl
                        aria-label="文件规格"
                        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
                      >
                        {filename ? (
                          <FileMetadata label="文件名" value={filename} />
                        ) : null}
                        {format ? (
                          <>
                            <FileMetadata
                              label="分辨率"
                              value={`${format.width}×${format.height}`}
                            />
                            <FileMetadata
                              label="编码"
                              value={`${format.video_codec_family.toUpperCase()} + ${audioCodecLabel(format.audio_codec_family)}`}
                            />
                          </>
                        ) : null}
                        {state.job.finished_at ? (
                          <FileMetadata
                            label="完成时间"
                            value={formatDate(state.job.finished_at)}
                          />
                        ) : null}
                        <FileMetadata
                          label="执行次数"
                          value={`第 ${state.job.attempt} 次执行`}
                        />
                      </dl>
                    </>
                  ) : null}

                  {!isTerminalDownloadStatus(state.job.status) ? (
                    <FieldDescription aria-live="polite">
                      {state.socketStatus === TaskSocketStatusCode.Connected
                        ? '实时状态已连接'
                        : state.socketStatus === TaskSocketStatusCode.Degraded
                          ? '实时连接中断，正在低频恢复'
                          : '正在连接实时状态'}
                    </FieldDescription>
                  ) : null}

                  <Separator />

                  <div className="flex flex-wrap items-center gap-2.5 [&>div:first-child]:w-auto">
                    {state.job.status !== DownloadStatusCode.Failed ? (
                      <DownloadTaskActions
                        action={state.action}
                        job={state.job}
                        onDownload={state.download}
                        onRetry={() => void retry()}
                      />
                    ) : null}
                    {!gallery && !collection ? (
                      state.job.status === DownloadStatusCode.Succeeded &&
                      state.job.file_available ? (
                        <Button asChild variant="secondary">
                          <a href="#download-analysis">
                            <Robot aria-hidden data-icon="inline-start" />
                            AI 拉片分析
                          </a>
                        </Button>
                      ) : (
                        <Button disabled variant="secondary">
                          <Robot aria-hidden data-icon="inline-start" />
                          AI 拉片分析
                        </Button>
                      )
                    ) : null}
                    <div className="flex flex-wrap items-center gap-2.5">
                      <DownloadCancelAction
                        action={state.action}
                        job={state.job}
                        onCancel={state.cancel}
                      />
                      {!isTerminalDownloadStatus(state.job.status) ? (
                        <>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                aria-label="更多任务操作"
                                disabled={state.action !== null}
                                ref={menuTriggerRef}
                                size="icon"
                                variant="outline"
                              >
                                <DotsThreeIcon aria-hidden />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuGroup>
                                <DropdownMenuItem
                                  onSelect={() => {
                                    window.setTimeout(
                                      () => setDeleteOpen(true),
                                      0,
                                    );
                                  }}
                                >
                                  <TrashIcon aria-hidden />
                                  删除任务
                                </DropdownMenuItem>
                              </DropdownMenuGroup>
                            </DropdownMenuContent>
                          </DropdownMenu>
                          <DownloadDeleteDialog
                            active
                            busy={state.action === 'delete'}
                            disabled={state.action !== null}
                            onCloseAutoFocus={(event) => {
                              event.preventDefault();
                              menuTriggerRef.current?.focus();
                            }}
                            onDelete={remove}
                            onOpenChange={setDeleteOpen}
                            open={deleteOpen}
                            showTrigger={false}
                          />
                        </>
                      ) : (
                        <DownloadDeleteDialog
                          active={false}
                          busy={state.action === 'delete'}
                          disabled={state.action !== null}
                          onDelete={remove}
                        />
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </section>
          </MediaResult>

          {state.job.status === DownloadStatusCode.Succeeded &&
          state.job.file_available &&
          !gallery &&
          !collection &&
          duration ? (
            <WatermarkPanel jobId={state.job.id} />
          ) : null}

          {state.job.status === DownloadStatusCode.Succeeded ? (
            !gallery && !collection ? (
              <section
                aria-label="AI 分析"
                className="mt-2"
                id="download-analysis"
                tabIndex={-1}
              >
                <DeferredContent
                  eager={Boolean(analysisId)}
                  placeholder={
                    <Skeleton
                      aria-label="分析面板占位"
                      className="aspect-video w-full rounded-xl"
                    />
                  }
                >
                  <AnalysisPanel
                    analysisId={analysisId}
                    downloadId={state.job.id}
                    onSelectTime={
                      state.job.file_available && previewReady
                        ? selectTime
                        : undefined
                    }
                    playbackUnavailableReason={
                      state.job.file_available
                        ? undefined
                        : '原视频文件已清理，分析结果仍可阅读；重新获取视频后才能回看时间证据。'
                    }
                  />
                </DeferredContent>
              </section>
            ) : null
          ) : isTerminalDownloadStatus(state.job.status) ? null : (
            <FieldDescription>
              下载并验证完成后，可继续生成视觉分镜、高光与资产目录。
            </FieldDescription>
          )}
        </div>
      ) : null}
    </div>
  );
}

function errorTitle(kind: 'load' | 'sync' | 'action' | null) {
  if (kind === 'load') return '无法读取下载任务';
  if (kind === 'sync') return '状态同步暂时中断';
  if (kind === 'action') return '操作未完成';
  return '请求未完成';
}

function DownloadJobSkeleton() {
  return (
    <div className="tool-detail">
      <PageNavigation fallbackHref="/history" />
      <MediaResultSkeleton label="正在读取下载任务" />
    </div>
  );
}

function formatLabel(
  format: API.SemanticPlanResponse | null | undefined,
  duration: number | undefined,
  mediaKind: API.MediaKind | undefined,
  assetCount: number | undefined,
) {
  if (mediaKind === 'image_gallery') {
    return `${assetCount ?? 0} 张原图 · ZIP`;
  }
  if (mediaKind === 'video_collection') {
    return `${assetCount ?? 0} 个视频 · ZIP`;
  }
  if (!format) return duration ? formatDuration(duration) : '正在读取媒体信息';
  return `${format.width}×${format.height} · ${format.video_codec_family.toUpperCase()} + ${audioCodecLabel(format.audio_codec_family)}${duration ? ` · ${formatDuration(duration)}` : ''}`;
}

function FileMetadata({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-border/80 bg-surface/60 px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-mono text-xs font-medium text-foreground [overflow-wrap:anywhere]">
        {value}
      </dd>
    </div>
  );
}

const dateFormatter = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'short',
  timeStyle: 'medium',
});

function formatDate(value: string) {
  return dateFormatter.format(new Date(value));
}

function NewDownloadToast({ jobId }: { jobId: string }) {
  useEffect(() => {
    const id = toast.success('已创建下载任务', {
      id: jobId,
      action: (
        <Button asChild size="sm">
          <Link href={`/downloads/detail?jobId=${encodeURIComponent(jobId)}`}>
            查看
          </Link>
        </Button>
      ),
    });
    return () => {
      toast.dismiss(id);
    };
  }, [jobId]);
  return null;
}
