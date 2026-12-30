'use client';

import { ArrowClockwise, DownloadSimple, Robot } from '@phosphor-icons/react';
import { useState } from 'react';
import AnalysisConfigurator from '@/components/analysis/analysis-configurator';
import AnalysisDeleteDialog from '@/components/analysis/analysis-delete-dialog';
import AnalysisNativeReport from '@/components/analysis/analysis-native-report';
import {
  AnalysisReportStatusCode,
  AnalysisStatusCode,
  analysisReportStatusLabel,
  isActiveAnalysisStatus,
  stageLabels,
  statusLabels,
} from '@/components/analysis/analysis-panel-model';
import AnalysisReportDownloadLink from '@/components/analysis/analysis-report-download-link';
import AnalysisReportPreview from '@/components/analysis/analysis-report-preview';
import AnalysisStorageNotice from '@/components/analysis/analysis-storage-notice';
import AnalysisVideoResult, {
  isVideoAnalysisResult,
} from '@/components/analysis/analysis-video-result';
import { useAnalysisJob } from '@/components/analysis/use-analysis-job';
import { FeedbackNotice } from '@/components/layout/feedback-notice';
import { PageErrorNotice } from '@/components/layout/page-error-notice';
import StatusMark, {
  type StatusMarkStatus,
} from '@/components/react-bits/StatusMark';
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
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import { Spinner } from '@/components/ui/spinner';
import { localizedErrorMessage } from '@/lib/error-messages';
import { TaskSocketStatusCode } from '@/lib/task-socket';

function toStatusMark(status: API.AnalysisStatus): StatusMarkStatus {
  if (status === AnalysisStatusCode.Succeeded) return 'done';
  if (status === AnalysisStatusCode.Failed) return 'failed';
  if (status === AnalysisStatusCode.Cancelled) return 'cancelled';
  if (status === AnalysisStatusCode.Queued) return 'pending';
  return 'running';
}

export default function AnalysisPanel({
  downloadId,
  analysisId,
  onSelectTime,
  playbackUnavailableReason = '视频预览尚未就绪，请在上方播放器检查或重新加载。',
  pollIntervalMs = 1500,
}: {
  downloadId: string;
  analysisId?: string;
  onSelectTime?: (milliseconds: number) => void;
  playbackUnavailableReason?: string;
  pollIntervalMs?: number;
}) {
  const state = useAnalysisJob(downloadId, pollIntervalMs, 'video', analysisId);
  const [creating, setCreating] = useState(false);

  if (state.loading && state.action !== 'start') {
    return (
      <Card>
        <CardContent
          className="flex items-center gap-2.5 py-6 text-sm text-muted-foreground"
          role="status"
        >
          <Spinner aria-hidden />
          <span>正在读取分析记录</span>
        </CardContent>
      </Card>
    );
  }
  if (state.errorKind === 'load' && state.error) {
    return (
      <PageErrorNotice
        compact
        message={state.error}
        onRetry={() => void state.retryPoll()}
        title="暂时无法读取分析记录"
      />
    );
  }

  const completedResult = state.job?.result;
  if (
    state.job?.status === AnalysisStatusCode.Succeeded &&
    completedResult &&
    (isVideoAnalysisResult(completedResult, state.job.input_kind) ||
      completedResult.kind === 'skill_report')
  ) {
    const formats = new Set(
      state.job.report?.status === AnalysisReportStatusCode.Available
        ? state.job.report.artifacts.map((artifact) => artifact.format)
        : [],
    );
    const reportAvailable = formats.has('markdown') && formats.has('docx');
    return (
      <div className="flex flex-col gap-6 pt-4">
        {state.error ? (
          <FeedbackNotice
            description={state.error}
            onRetry={state.errorKind === 'sync' ? state.retryPoll : undefined}
            presentation="toast"
            title={
              state.errorKind === 'sync' ? '分析状态同步失败' : '操作未完成'
            }
            tone="error"
          />
        ) : null}

        <Card>
          <CardHeader className="border-b border-border/80 pb-4">
            {completedResult.kind !== 'video_article' ? (
              <CardTitle className="text-base font-medium">
                <h2>{completedResult.title}</h2>
              </CardTitle>
            ) : (
              <CardTitle>AI 分析报告</CardTitle>
            )}
            <CardDescription className="flex flex-wrap items-center gap-2.5 pt-1">
              <StatusMark
                doneColor="var(--success)"
                label={null}
                size={15}
                status="done"
              />
              <Badge variant="success">已完成</Badge>
              <span className="font-mono text-xs tabular-nums">
                第 {state.job.run_no} 次执行
              </span>
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              {reportAvailable ? (
                <>
                  <Button asChild size="sm" variant="outline">
                    <AnalysisReportDownloadLink
                      analysisId={state.job.id}
                      download={`analysis-report-${state.job.id}.md`}
                      format="md"
                    >
                      <DownloadSimple data-icon="inline-start" />
                      导出 Markdown
                    </AnalysisReportDownloadLink>
                  </Button>
                  <Button asChild size="sm">
                    <AnalysisReportDownloadLink
                      analysisId={state.job.id}
                      download={`analysis-report-${state.job.id}.docx`}
                      format="docx"
                    >
                      <DownloadSimple data-icon="inline-start" />
                      导出 DOCX
                    </AnalysisReportDownloadLink>
                  </Button>
                </>
              ) : null}
              <Button
                disabled={
                  Boolean(state.action) ||
                  completedResult.kind === 'skill_report' ||
                  state.job.error_code === 'analysis_outcome_unknown'
                }
                onClick={() => void state.retry()}
                size="sm"
                variant="secondary"
              >
                {state.action === 'retry' ? (
                  <Spinner aria-hidden data-icon="inline-start" />
                ) : (
                  <ArrowClockwise data-icon="inline-start" />
                )}
                {state.action === 'retry' ? '正在重新分析' : '重新分析'}
              </Button>
              <Button
                disabled={Boolean(state.action)}
                onClick={() => setCreating(!creating)}
                size="sm"
                variant="ghost"
              >
                {creating ? '收起新建任务' : '新建分析'}
              </Button>
              <AnalysisDeleteDialog
                busy={state.action === 'delete'}
                disabled={Boolean(state.action)}
                onDelete={state.remove}
              />
            </div>

            {!reportAvailable ? (
              <FeedbackNotice
                description={
                  completedResult.kind === 'skill_report'
                    ? '历史报告仅保留已保存的正文；请使用最新 Skill 新建任务以分析这份视频。'
                    : '分析结果仍可查看，但报告文件已被清理或暂时不可读取。你可以重新分析以生成新报告。'
                }
                title="报告已清理或暂时不可用"
                tone="error"
              />
            ) : null}

            <AnalysisStorageNotice />

            {!onSelectTime ? (
              <p className="text-xs text-muted-foreground">
                {playbackUnavailableReason}
              </p>
            ) : null}

            {creating ? (
              <>
                <Separator />
                <AnalysisConfigurator
                  busy={state.action === 'start'}
                  inputId={downloadId}
                  onStart={(input) => {
                    setCreating(false);
                    void state.start(input);
                  }}
                />
              </>
            ) : null}
          </CardContent>
        </Card>

        {state.job.report?.status === 'available' ? (
          <AnalysisNativeReport
            analysisId={state.job.id}
            artifacts={state.job.report.artifacts}
          />
        ) : null}

        {completedResult.kind === 'skill_report' ? (
          <Card>
            <CardContent>
              <AnalysisReportPreview
                markdown={state.job.report_markdown ?? ''}
              />
            </CardContent>
          </Card>
        ) : (
          <AnalysisVideoResult
            onSelectTime={onSelectTime}
            reportMarkdown={state.job.report_markdown}
            result={completedResult}
            skillId={state.job.skill_id}
          />
        )}
      </div>
    );
  }

  return (
    <Card className="mt-4">
      <CardHeader className="border-b border-border/80 pb-4">
        <CardTitle className="flex items-center gap-2 text-base font-medium">
          <Robot aria-hidden className="size-4 text-brand" />
          <h2 id="analysis-title">AI 智能分析</h2>
        </CardTitle>
        <CardDescription>
          根据视频材料撰写文章、审阅成片、拆解素材，或制定传播方案。
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-5">
        {state.error ? (
          <FeedbackNotice
            description={state.error}
            onRetry={state.errorKind === 'sync' ? state.retryPoll : undefined}
            presentation="toast"
            title={
              state.errorKind === 'sync' ? '分析状态同步失败' : '操作未完成'
            }
            tone="error"
          />
        ) : null}

        {!state.job ? (
          <AnalysisConfigurator
            busy={state.action === 'start'}
            inputId={downloadId}
            onStart={state.start}
          />
        ) : (
          <AnalysisJobState
            job={state.job}
            onSelectTime={onSelectTime}
            playbackUnavailableReason={playbackUnavailableReason}
            state={state}
          />
        )}

        {state.job && !isActiveAnalysisStatus(state.job.status) ? (
          <div className="flex flex-col gap-4 border-t border-border/80 pt-4">
            <Button
              className="w-fit"
              disabled={Boolean(state.action)}
              onClick={() => setCreating(!creating)}
              size="sm"
              variant="secondary"
            >
              {creating ? '收起新建任务' : '新建分析'}
            </Button>
            {creating ? (
              <AnalysisConfigurator
                busy={state.action === 'start'}
                inputId={downloadId}
                onStart={(input) => {
                  setCreating(false);
                  void state.start(input);
                }}
              />
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function AnalysisJobState({
  job,
  state,
  onSelectTime,
  playbackUnavailableReason,
}: {
  job: API.AnalysisResponse;
  state: ReturnType<typeof useAnalysisJob>;
  onSelectTime?: (milliseconds: number) => void;
  playbackUnavailableReason: string;
}) {
  const cancellable = isActiveAnalysisStatus(job.status);
  return (
    <div className="flex w-full flex-col gap-4">
      <div className="flex items-center justify-between gap-4 text-sm font-medium">
        <div className="flex items-center gap-2">
          <StatusMark
            color="var(--brand)"
            doneColor="var(--success)"
            errorColor="var(--destructive)"
            label={null}
            progress={cancellable ? job.progress / 100 : undefined}
            size={16}
            status={toStatusMark(job.status)}
          />
          <span>{statusLabels[job.status]}</span>
        </div>
        <span className="font-mono text-xs tabular-nums">{job.progress}%</span>
      </div>

      <Progress aria-label={`分析进度 ${job.progress}%`} value={job.progress} />

      <p className="text-xs text-muted-foreground">
        第 {job.run_no} 次执行 · 当前阶段：
        {job.stage ? stageLabels[job.stage] : '等待调度'} ·{' '}
        {job.attempt > 0
          ? `本次第 ${job.attempt} 个技术尝试`
          : '尚未开始技术尝试'}
      </p>

      <AnalysisStorageNotice />

      {job.status === AnalysisStatusCode.Failed ? (
        <PageErrorNotice
          compact
          message={
            localizedErrorMessage(job.error_code) ??
            'AI 分析未能完成，请稍后重试。'
          }
          title="分析失败"
        />
      ) : null}

      <p aria-live="polite" className="text-xs text-muted-foreground">
        {state.socketStatus === TaskSocketStatusCode.Connected
          ? '实时状态已连接'
          : state.socketStatus === TaskSocketStatusCode.Degraded
            ? '实时连接中断，正在低频恢复'
            : '正在连接实时状态'}
      </p>

      <div className="flex flex-wrap gap-2.5 pt-1">
        {cancellable ? (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                disabled={Boolean(state.action)}
                size="sm"
                variant="outline"
              >
                {state.action === 'cancel' ? (
                  <Spinner aria-hidden data-icon="inline-start" />
                ) : null}
                取消分析
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent size="sm">
              <AlertDialogHeader>
                <AlertDialogMedia>
                  <Robot aria-hidden />
                </AlertDialogMedia>
                <AlertDialogTitle>取消当前分析任务？</AlertDialogTitle>
                <AlertDialogDescription>
                  确认后将停止当前分析。你之后仍可重新发起分析任务。
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>继续分析</AlertDialogCancel>
                <AlertDialogAction
                  disabled={Boolean(state.action)}
                  onClick={state.cancel}
                  variant="destructive"
                >
                  确认取消分析
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : null}
        {job.status === AnalysisStatusCode.Failed ||
        job.status === AnalysisStatusCode.Cancelled ? (
          <Button
            disabled={
              Boolean(state.action) ||
              job.error_code === 'analysis_outcome_unknown'
            }
            onClick={() => void state.retry()}
            size="sm"
          >
            {state.action === 'retry' ? (
              <Spinner aria-hidden data-icon="inline-start" />
            ) : null}
            {state.action === 'retry' ? '正在重试' : '重试分析'}
          </Button>
        ) : null}
        <AnalysisDeleteDialog
          busy={state.action === 'delete'}
          disabled={Boolean(state.action)}
          onDelete={state.remove}
        />
      </div>

      <p className="text-xs text-muted-foreground">
        结果会按所选任务检查结构、材料引用与事实范围。
      </p>

      {job.report?.status === 'available' ? (
        <AnalysisNativeReport
          analysisId={job.id}
          artifacts={job.report.artifacts}
        />
      ) : null}

      {isVideoAnalysisResult(job.result, job.input_kind) ? (
        <div className="mt-4 flex flex-col gap-4 border-t border-border/80 pt-5">
          <div className="flex flex-wrap items-center gap-2.5">
            <Badge variant="secondary">
              {analysisReportStatusLabel(job.report?.status)}
            </Badge>
            {job.current_report_id ? (
              <>
                <Button asChild size="sm" variant="outline">
                  <AnalysisReportDownloadLink analysisId={job.id} format="md">
                    下载上一版 Markdown
                  </AnalysisReportDownloadLink>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <AnalysisReportDownloadLink analysisId={job.id} format="docx">
                    下载上一版 DOCX
                  </AnalysisReportDownloadLink>
                </Button>
              </>
            ) : null}
          </div>
          {!onSelectTime ? (
            <p className="text-xs text-muted-foreground">
              {playbackUnavailableReason}
            </p>
          ) : null}
          <AnalysisVideoResult
            onSelectTime={onSelectTime}
            reportMarkdown={job.report_markdown}
            result={job.result}
            skillId={job.skill_id}
          />
        </div>
      ) : null}
    </div>
  );
}
