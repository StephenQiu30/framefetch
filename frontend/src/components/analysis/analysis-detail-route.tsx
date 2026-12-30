'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { getAnalysisHistoryRecord, listAnalysisRuns } from '@/api/analyses';
import AnalysisDeleteDialog from '@/components/analysis/analysis-delete-dialog';
import AnalysisNativeReport from '@/components/analysis/analysis-native-report';
import {
  AnalysisStatusCode,
  stageLabels,
  statusLabels,
} from '@/components/analysis/analysis-panel-model';
import AnalysisReportDownloadLink from '@/components/analysis/analysis-report-download-link';
import AnalysisReportPreview from '@/components/analysis/analysis-report-preview';
import AnalysisVideoResult, {
  isVideoAnalysisResult,
} from '@/components/analysis/analysis-video-result';
import { useAnalysisJob } from '@/components/analysis/use-analysis-job';
import { useAnalysisSkills } from '@/components/analysis/use-analysis-skills';
import ContentResultView from '@/components/content/content-result-view';
import { historyRecordLabel } from '@/components/intake/history-record-presentation';
import { DataTable } from '@/components/layout/data-table';
import { FeedbackNotice } from '@/components/layout/feedback-notice';
import { markNavigationPush } from '@/components/layout/navigation-state';
import { PageEmptyNotice } from '@/components/layout/page-empty-notice';
import { PageErrorNotice } from '@/components/layout/page-error-notice';
import { PageHeader } from '@/components/layout/page-header';
import { PageNavigation } from '@/components/layout/page-navigation';
import {
  DEFAULT_PAGE_SIZE,
  PagePagination,
} from '@/components/layout/page-pagination';
import { TableDateTime } from '@/components/layout/table-date-time';
import StatusMark, {
  type StatusMarkStatus,
} from '@/components/react-bits/StatusMark';
import { ScreenplayResultView } from '@/components/screenplay/screenplay-result-view';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ItemDescription, ItemTitle } from '@/components/ui/item';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { localizedErrorMessage } from '@/lib/error-messages';
import { privateQueryKey } from '@/lib/query-keys';
import { displayError } from '@/lib/request-error';

function toStatusMark(status: API.AnalysisStatus): StatusMarkStatus {
  if (status === AnalysisStatusCode.Succeeded) return 'done';
  if (status === AnalysisStatusCode.Failed) return 'failed';
  if (status === AnalysisStatusCode.Cancelled) return 'cancelled';
  if (status === AnalysisStatusCode.Queued) return 'pending';
  return 'running';
}

export default function AnalysisDetailRoute() {
  const id = useSearchParams().get('analysisId')?.trim();
  return (
    <div className="tool-detail">
      <PageNavigation fallbackHref="/history/activity" />
      {id ? (
        <AnalysisDetail id={id} key={id} />
      ) : (
        <div className="flex flex-col gap-6">
          <PageHeader title="AI 分析详情" />
          <Card className="p-6">
            <PageEmptyNotice
              description="请从我的处理记录选择一条分析记录。"
              title="缺少分析记录"
            />
          </Card>
        </div>
      )}
    </div>
  );
}

function AnalysisDetail({ id }: { id: string }) {
  const record = useQuery({
    queryKey: privateQueryKey('analysis-history-record', id),
    queryFn: ({ signal }) =>
      getAnalysisHistoryRecord({ analysis_id: id }, { signal }),
  });
  if (record.isPending)
    return (
      <div
        aria-label="正在读取分析记录"
        className="flex flex-col gap-6"
        role="status"
      >
        <PageHeader title="AI 分析详情" />
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="aspect-video w-full rounded-xl" />
      </div>
    );
  if (record.error && !record.data)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="AI 分析详情" />
        <PageErrorNotice
          message={displayError(record.error)}
          onRetry={() => void record.refetch()}
          title="分析记录不可用"
          titleAs="h2"
        />
      </div>
    );
  if (!record.data) return null;
  return <AnalysisDetailContent record={record.data} />;
}

function AnalysisDetailContent({
  record,
}: {
  record:
    | API.VideoAnalysisHistoryRecordResponse
    | API.ScreenplayAnalysisHistoryRecordResponse
    | API.ContentCreationHistoryRecordResponse
    | API.SkillAnalysisHistoryRecordResponse;
}) {
  const router = useRouter();
  const kind =
    record.record_type === 'skill_analysis'
      ? 'skill'
      : record.record_type === 'content_creation'
        ? 'content'
        : record.record_type === 'screenplay_analysis'
          ? 'screenplay'
          : 'video';
  const state = useAnalysisJob('', 3000, kind, record.id);
  const skills = useAnalysisSkills(kind);
  const skillName =
    skills.skills.find((skill) => skill.id === record.skill_id)?.display_name ??
    record.skill_id;
  const [confirmRetry, setConfirmRetry] = useState(false);
  const job = state.job;
  const active =
    job && ['queued', 'running', 'retry_wait'].includes(job.status);
  const sourceHref = record.document_id
    ? `/documents/detail?documentId=${encodeURIComponent(record.document_id)}`
    : record.download_id
      ? `/downloads/detail?jobId=${encodeURIComponent(record.download_id)}`
      : null;
  const canReviewVideo =
    kind === 'video' &&
    Boolean(record.download_id) &&
    !record.document_id &&
    record.source_availability === 'available';

  function reviewTime(timeMs: number) {
    if (
      !sourceHref ||
      !canReviewVideo ||
      !Number.isSafeInteger(timeMs) ||
      timeMs < 0
    )
      return;
    const target = `${sourceHref}&analysisId=${encodeURIComponent(record.id)}&timeMs=${timeMs}`;
    markNavigationPush(target);
    router.push(target);
  }

  const allHref = record.document_id
    ? `/history/activity?document_id=${encodeURIComponent(record.document_id)}`
    : record.download_id
      ? `/history/activity?download_id=${encodeURIComponent(record.download_id)}`
      : '/history/activity';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="ghost">
              <Link href={allHref}>查看本素材全部记录</Link>
            </Button>
            {sourceHref && record.source_availability === 'available' ? (
              <Button asChild size="sm" variant="secondary">
                <Link href={sourceHref}>查看源文件 / 新建分析</Link>
              </Button>
            ) : null}
          </div>
        }
        description={`${historyRecordLabel(record)} · ${skillName} · ${record.output_language}`}
        title={<span className="[overflow-wrap:anywhere]">{record.title}</span>}
      />

      {record.source_availability === 'unavailable' ? (
        <Alert>
          <AlertDescription>
            源文件不可用，无法重新执行；已有分析结果仍可查看。
          </AlertDescription>
        </Alert>
      ) : null}

      {state.loading ? (
        <p className="text-sm text-muted-foreground" role="status">
          正在读取分析结果…
        </p>
      ) : null}

      {state.error ? (
        <FeedbackNotice
          action={
            <Button
              onClick={() => void state.retryPoll()}
              size="sm"
              variant="secondary"
            >
              重新读取
            </Button>
          }
          description={state.error}
          onRetry={state.errorKind === 'sync' ? state.retryPoll : undefined}
          presentation={state.errorKind === 'load' ? 'inline' : 'toast'}
          title="无法完成操作"
          tone="error"
        />
      ) : null}

      {!state.loading && !job && !state.error ? (
        <Card className="p-6">
          <PageEmptyNotice
            description="返回我的处理记录查看其他记录。"
            title="分析记录已删除"
          />
        </Card>
      ) : null}

      {job ? (
        <>
          <Card size="sm">
            <CardContent className="flex flex-col gap-4">
              <div
                aria-live="polite"
                className="flex flex-wrap items-center gap-2.5 text-sm"
              >
                <StatusMark
                  color="var(--brand)"
                  doneColor="var(--success)"
                  errorColor="var(--destructive)"
                  label={null}
                  progress={active ? job.progress / 100 : undefined}
                  size={16}
                  status={toStatusMark(job.status)}
                />
                <Badge
                  variant={
                    job.status === AnalysisStatusCode.Succeeded
                      ? 'success'
                      : job.status === AnalysisStatusCode.Failed
                        ? 'destructive'
                        : 'secondary'
                  }
                >
                  {record.cancel_requested_at && active
                    ? '正在取消'
                    : statusLabels[job.status]}
                </Badge>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {job.run_trigger === 'manual_edit'
                    ? `第 ${job.run_no} 份报告 · 历史人工稿`
                    : `第 ${job.run_no} 次执行`}
                  {active
                    ? ` · ${job.progress}%${job.stage ? ` · ${stageLabels[job.stage]}` : ''}`
                    : ''}
                </span>
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  {active ? (
                    <Button
                      disabled={
                        Boolean(state.action) ||
                        Boolean(record.cancel_requested_at)
                      }
                      onClick={() => void state.cancel()}
                      size="sm"
                      variant="outline"
                    >
                      取消分析
                    </Button>
                  ) : (
                    <Button
                      disabled={
                        Boolean(state.action) ||
                        job.error_code === 'analysis_outcome_unknown' ||
                        record.record_type === 'skill_analysis' ||
                        record.record_type === 'content_creation' ||
                        record.source_availability !== 'available'
                      }
                      onClick={() => setConfirmRetry(true)}
                      size="sm"
                      variant="secondary"
                    >
                      {job.status === 'succeeded' ? '重新运行' : '重试'}
                    </Button>
                  )}
                  <AnalysisDeleteDialog
                    busy={state.action === 'delete'}
                    disabled={Boolean(state.action)}
                    onDelete={state.remove}
                  />
                  {job.report?.status === 'available'
                    ? (['md', 'docx'] as const).map((format) => (
                        <Button
                          asChild
                          key={format}
                          size="sm"
                          variant={format === 'docx' ? 'default' : 'outline'}
                        >
                          <AnalysisReportDownloadLink
                            analysisId={job.id}
                            download={`analysis-${job.id}.${format}`}
                            format={format}
                          >
                            导出 {format === 'md' ? 'Markdown' : 'DOCX'}
                          </AnalysisReportDownloadLink>
                        </Button>
                      ))
                    : null}
                </div>
              </div>

              {active ? (
                <Progress aria-label="分析进度" value={job.progress} />
              ) : null}
            </CardContent>
          </Card>

          {confirmRetry ? (
            <FeedbackNotice
              action={
                <div className="flex gap-2">
                  <Button
                    disabled={
                      Boolean(state.action) ||
                      job.error_code === 'analysis_outcome_unknown'
                    }
                    onClick={() => {
                      setConfirmRetry(false);
                      void state.retry();
                    }}
                    size="sm"
                  >
                    确认执行
                  </Button>
                  <Button
                    onClick={() => setConfirmRetry(false)}
                    size="sm"
                    variant="ghost"
                  >
                    取消
                  </Button>
                </div>
              }
              description="将保留任务编号并增加执行次数，可能消耗模型额度。调整材料或目的请新建任务。"
              title="按原配置重新运行"
            />
          ) : null}

          {job.error_code ? (
            <FeedbackNotice
              description={
                localizedErrorMessage(job.error_code) ??
                `错误代码：${job.error_code}`
              }
              title="分析任务未完成"
              tone="error"
            />
          ) : null}

          <div className="w-full min-w-0">
            {job.result?.kind === 'skill_report' ? (
              <Card>
                <CardContent>
                  <AnalysisReportPreview
                    markdown={job.report_markdown ?? job.result.body}
                  />
                </CardContent>
              </Card>
            ) : isVideoAnalysisResult(job.result, job.input_kind) ? (
              <AnalysisVideoResult
                onSelectTime={canReviewVideo ? reviewTime : undefined}
                reportMarkdown={job.report_markdown}
                result={job.result}
              />
            ) : job.result?.kind === 'content_document' ? (
              <ContentResultView
                analysisId={job.id}
                historicalEdit={job.run_trigger === 'manual_edit'}
                markdown={job.report_markdown}
                reportId={job.current_report_id}
                result={job.result}
              />
            ) : job.result ? (
              <ScreenplayResultView
                reportMarkdown={job.report_markdown}
                result={job.result}
              />
            ) : null}
            {job.report?.status === 'available' ? (
              <AnalysisNativeReport
                analysisId={job.id}
                artifacts={job.report.artifacts}
              />
            ) : null}
          </div>

          <AnalysisRuns
            active={Boolean(active)}
            id={job.id}
            key={`${job.id}:${job.run_no}`}
            runNo={job.run_no}
          />
        </>
      ) : null}
    </div>
  );
}

export function AnalysisRuns({
  id,
  runNo,
  active,
}: {
  id: string;
  runNo: number;
  active: boolean;
}) {
  const [cursors, setCursors] = useState<(number | undefined)[]>([undefined]);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const before = cursors.at(-1);
  const runs = useQuery({
    queryKey: privateQueryKey(
      'analysis-runs',
      id,
      runNo,
      before,
      pageSize,
      active,
    ),
    queryFn: ({ signal }) =>
      listAnalysisRuns(
        { analysis_id: id, before_run_no: before, limit: pageSize },
        { signal },
      ),
    refetchInterval: (query) => (active && !query.state.error ? 3000 : false),
  });

  return (
    <section aria-label="运行记录" className="mt-4 flex flex-col gap-4">
      <h2 className="type-page-title text-foreground">运行记录</h2>
      {runs.error ? (
        <FeedbackNotice
          action={
            <Button onClick={() => void runs.refetch()} size="sm">
              重试
            </Button>
          }
          description={displayError(runs.error)}
          title="运行记录读取失败"
          tone="error"
        />
      ) : null}
      {runs.isPending ? (
        <p className="text-sm text-muted-foreground" role="status">
          正在读取运行记录…
        </p>
      ) : null}
      {runs.data?.items.length ? (
        <DataTable
          caption="分析运行记录"
          columns={[
            {
              id: 'run',
              header: '执行',
              className: 'w-full whitespace-normal [overflow-wrap:anywhere]',
              hideable: false,
              cell: (run) => (
                <div className="flex flex-col gap-1.5">
                  <ItemTitle>
                    {run.trigger === 'manual_edit'
                      ? `第 ${run.run_no} 份报告 · 历史人工稿`
                      : `第 ${run.run_no} 次`}
                  </ItemTitle>
                  <div className="flex flex-col gap-1.5 lg:hidden">
                    <Badge variant="secondary">
                      {statusLabels[run.status]}
                    </Badge>
                    <time
                      className="font-mono text-xs text-muted-foreground"
                      dateTime={run.created_at}
                    >
                      {new Date(run.created_at).toLocaleString('zh-CN', {
                        hour12: false,
                      })}
                    </time>
                  </div>
                  {run.error_code ? (
                    <ItemDescription className="line-clamp-none">
                      {localizedErrorMessage(run.error_code) ??
                        '这次运行未完成，请查看任务状态。'}
                    </ItemDescription>
                  ) : null}
                </div>
              ),
            },
            {
              id: 'status',
              header: '状态',
              className: 'hidden whitespace-nowrap lg:table-cell',
              cell: (run) => (
                <Badge
                  variant={
                    run.status === AnalysisStatusCode.Succeeded
                      ? 'success'
                      : run.status === AnalysisStatusCode.Failed
                        ? 'destructive'
                        : 'secondary'
                  }
                >
                  {statusLabels[run.status]}
                </Badge>
              ),
            },
            {
              id: 'created',
              header: '创建时间',
              className: 'hidden whitespace-nowrap lg:table-cell',
              cell: (run) => <TableDateTime seconds value={run.created_at} />,
            },
          ]}
          data={runs.data.items}
          getRowId={(run) => run.id}
        />
      ) : null}
      {runs.data && !runs.data.items.length && !runs.error ? (
        <p className="text-sm text-muted-foreground">还没有运行记录。</p>
      ) : null}
      {runs.data && (runs.data.items.length > 0 || cursors.length > 1) ? (
        <PagePagination
          ariaLabel="运行记录分页"
          busy={runs.isFetching}
          hasNext={Boolean(runs.data.next_before_run_no)}
          onPageChange={(page) => {
            const nextBefore = runs.data?.next_before_run_no;
            if (page < cursors.length) {
              setCursors((value) => value.slice(0, page));
            } else if (page === cursors.length + 1 && nextBefore != null) {
              setCursors((value) => [...value, nextBefore]);
            }
          }}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setCursors([undefined]);
          }}
          page={cursors.length}
          pageSize={pageSize}
        />
      ) : null}
    </section>
  );
}
