'use client';

import { DownloadSimple, UploadSimple } from '@phosphor-icons/react';
import FormatPicker from '@/components/intake/format-picker';
import { PageHeader } from '@/components/layout/page-header';
import MediaCover from '@/components/media/media-cover';
import { MediaResult } from '@/components/media/media-result';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { FieldDescription } from '@/components/ui/field';
import { formatDuration } from '@/lib/format';
import { useT } from '@/lib/i18n/i18n-provider';
import { audioCodecLabel } from '@/lib/media-format';

type InspectionWorkspaceProps = {
  embedded?: boolean;
  busy: boolean;
  inspection: API.InspectionResponse;
  onChange: (id: string) => void;
  onCreate: () => void;
  onUseUpload: () => void;
  selectedId: string;
};

export default function InspectionWorkspace({
  busy,
  embedded = false,
  inspection,
  onChange,
  onCreate,
  onUseUpload,
  selectedId,
}: InspectionWorkspaceProps) {
  const t = useT();
  const Heading = embedded ? 'h3' : 'h2';
  const downloadable = inspection.access_decision === 'downloadable';
  const selected = downloadable
    ? inspection.formats.find((item) => item.id === selectedId)
    : undefined;
  const gallery = inspection.media_kind === 'image_gallery';
  const collection = inspection.media_kind === 'video_collection';
  const platform =
    inspection.execution_context?.provider_key === 'wechat_channels'
      ? '微信视频号'
      : inspection.extractor_key;
  const best = downloadable
    ? inspection.formats.reduce<API.SemanticPlanResponse | null>(
        (currentBest, item) =>
          item.plan && (!currentBest || item.plan.height > currentBest.height)
            ? item.plan
            : currentBest,
        null,
      )
    : null;

  return (
    <div className="@container/inspection" data-slot="inspection-result">
      <MediaResult
        className="grid grid-cols-1 items-start gap-8 @3xl/inspection:grid-cols-[minmax(0,1.35fr)_minmax(20rem,1fr)] @3xl/inspection:gap-6"
        data-slot="inspection-layout"
      >
        <section
          aria-label={t('inspection.mediaInfo')}
          className="flex min-w-0 flex-col gap-5"
          data-slot="inspection-media"
        >
          <PageHeader
            title={inspection.title}
            titleAs={embedded ? 'h2' : 'h1'}
          />
          <div
            className="w-full overflow-hidden rounded-xl border border-border bg-surface shadow-xs"
            data-slot="media-result-frame"
          >
            <MediaCover
              alt={t('inspection.cover', { title: inspection.title })}
              fallback={{
                detail: inspectionDetailLabel(
                  inspection,
                  selected?.plan ?? undefined,
                ),
                eyebrow: platform,
                title: inspection.title,
              }}
              priority
              src={inspection.thumbnail_url}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Badge variant="brand">{platform}</Badge>
            <FieldDescription>{scopeLabel(inspection, t)}</FieldDescription>
          </div>

          <dl
            aria-label={t('inspection.specs')}
            className="grid grid-cols-2 gap-3 sm:grid-cols-4"
          >
            {inspection.duration_seconds > 0 ? (
              <Metadata
                label={t('inspection.duration')}
                value={formatDuration(inspection.duration_seconds)}
              />
            ) : null}
            {best ? (
              <Metadata
                label={t('inspection.highestQuality')}
                value={`${best.height}P`}
              />
            ) : null}
            <Metadata
              label={t('inspection.formats')}
              value={t('inspection.count', {
                count: downloadable ? inspection.formats.length : 0,
              })}
            />
            <Metadata
              label={t('inspection.source')}
              value={t(`inspection.${inspection.source_origin}`)}
            />
            {gallery ? (
              <Metadata
                label="媒体"
                value={`图文作品 · ${inspection.asset_count} 张原图`}
              />
            ) : collection ? (
              <Metadata
                label="媒体"
                value={`视频合集 · ${inspection.asset_count} 个视频`}
              />
            ) : null}
          </dl>

          {downloadable && inspection.user_action ? (
            <Alert>
              <AlertDescription>{inspection.user_action}</AlertDescription>
            </Alert>
          ) : null}
        </section>

        <section
          aria-label={t('inspection.settings')}
          className="min-w-0"
          data-slot="inspection-settings"
        >
          <Card>
            <CardHeader className="border-b border-border/80 pb-4">
              <CardTitle>
                <Heading>
                  {downloadable
                    ? gallery || collection
                      ? '下载内容'
                      : t('inspection.quality')
                    : decisionTitle(inspection)}
                </Heading>
              </CardTitle>
              {!downloadable ? (
                <CardDescription aria-live="polite">
                  {inspection.user_action ?? '当前来源不能创建下载任务。'}
                </CardDescription>
              ) : null}
            </CardHeader>

            <CardContent className="flex flex-col gap-5">
              {downloadable ? (
                <FormatPicker
                  formats={inspection.formats}
                  mediaKind={inspection.media_kind}
                  onChange={onChange}
                  selectedId={selectedId}
                  singleColumn
                />
              ) : null}

              {selected?.plan ? (
                <div className="flex flex-col gap-3">
                  <dl
                    aria-label={t('inspection.preset')}
                    aria-live="polite"
                    className="grid grid-cols-2 gap-2.5"
                  >
                    <Metadata
                      label={t('inspection.container')}
                      value={selected.plan.container_preference.toUpperCase()}
                    />
                    <Metadata
                      label={t('inspection.compatibility')}
                      value={compatibilityLabel(
                        selected.plan.compatibility_profile,
                        t,
                      )}
                    />
                    <Metadata
                      label={t('inspection.videoCodec')}
                      value={selected.plan.video_codec_family.toUpperCase()}
                    />
                    <Metadata
                      label={t('inspection.audioCodec')}
                      value={audioCodecLabel(selected.plan.audio_codec_family)}
                    />
                  </dl>
                  <FieldDescription>
                    {t('inspection.explanation')}
                  </FieldDescription>
                </div>
              ) : (gallery || collection) && selected ? (
                <dl className="grid grid-cols-2 gap-2.5">
                  <Metadata
                    label="媒体类型"
                    value={collection ? '视频合集' : '官方图文'}
                  />
                  <Metadata
                    label="内容数量"
                    value={`${inspection.asset_count} ${
                      collection ? '个视频' : '张原图'
                    }`}
                  />
                  <Metadata label="导出格式" value="ZIP" />
                  <Metadata
                    label="下载方式"
                    value={collection ? '视频打包' : '原图打包'}
                  />
                </dl>
              ) : null}
            </CardContent>

            {inspection.access_decision === 'export_required' ||
            downloadable ? (
              <CardFooter
                className="justify-end"
                data-slot="inspection-actions"
              >
                {inspection.access_decision === 'export_required' ? (
                  <Button className="w-full sm:w-fit" onClick={onUseUpload}>
                    <UploadSimple data-icon="inline-start" />
                    上传自有 MP4
                  </Button>
                ) : (
                  <Button
                    className="w-full sm:w-fit"
                    disabled={!selectedId || busy}
                    onClick={onCreate}
                    size="lg"
                  >
                    <DownloadSimple data-icon="inline-start" />
                    {busy ? t('inspection.creating') : t('inspection.start')}
                  </Button>
                )}
              </CardFooter>
            ) : null}
          </Card>
        </section>
      </MediaResult>
    </div>
  );
}

function decisionTitle(inspection: API.InspectionResponse) {
  const titles: Record<string, string> = {
    content_preview_only: '仅提供试看内容',
    content_supporter_only: '充电专属内容',
    content_paid_only: '付费内容暂不支持下载',
    content_export_required: '尚未提供文件导出授权',
    content_access_metadata_invalid: '内容权益信息无法确认',
  };
  const title = titles[inspection.restriction_reason ?? ''];
  if (title) return title;
  const decision = inspection.access_decision;
  if (decision === 'playback_only') return '仅支持官方播放';
  if (decision === 'export_required') return '需要导入自有文件';
  if (decision === 'blocked') return '当前不可下载';
  return '当前来源不可下载';
}

function Metadata({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-border/80 bg-surface/60 px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-mono text-xs font-medium text-foreground [overflow-wrap:anywhere]">
        {value}
      </dd>
    </div>
  );
}

function inspectionDetailLabel(
  inspection: API.InspectionResponse,
  selected: API.InspectionResponse['formats'][number]['plan'] | undefined,
) {
  if (inspection.media_kind === 'image_gallery') {
    return `${inspection.asset_count} 张原图 · ZIP`;
  }
  if (inspection.media_kind === 'video_collection') {
    return `${inspection.asset_count} 个视频 · ZIP`;
  }
  if (selected) {
    return `${selected.width}×${selected.height}`;
  }
  return '封面未提供';
}

function scopeLabel(
  inspection: API.InspectionResponse,
  t: ReturnType<typeof useT>,
) {
  const basis = inspection.rights_basis;
  const scope =
    basis === 'public_access' ||
    basis === 'official_asset_grant' ||
    basis === 'owner_authorized_export' ||
    basis === 'user_provided'
      ? t(`inspection.${basis}`)
      : t('inspection.unconfirmed');
  return inspection.execution_context
    ? `${scope} · ${t(inspection.execution_context.identity_used ? 'inspection.signedIn' : 'inspection.anonymous')}`
    : scope;
}

function compatibilityLabel(value: string, t: ReturnType<typeof useT>) {
  if (value === 'quality') return t('inspection.best');
  if (value === 'smallest') return t('inspection.smallest');
  return t('inspection.balanced');
}
