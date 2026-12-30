'use client';

import { ArrowUpRightIcon, SparkleIcon } from '@phosphor-icons/react';
import Image from 'next/image';
import { useTheme } from 'next-themes';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { previewPublicVideo } from '@/api/inspections';
import StarBorder from '@/components/react-bits/StarBorder';
import StatusMark from '@/components/react-bits/StatusMark';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { formatDuration } from '@/lib/format';
import { useLocale } from '@/lib/i18n/i18n-provider';
import { displayError } from '@/lib/request-error';
import { LinkDownloadForm } from './link-download-form';

export const exampleUrl = 'https://v.douyin.com/SAOR-qr2dcw/';

export function GuestWorkspace() {
  const locale = useLocale();
  const en = locale === 'en-US';
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === 'light';
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<API.PublicInspectionPreview | null>(
    null,
  );
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function inspect(value: string) {
    if (pending.current || !value.trim()) return;
    const controller = new AbortController();
    pending.current = controller;
    setUrl(value);
    setBusy(true);
    setResult(null);
    try {
      const data = await previewPublicVideo(
        { kind: 'public_url', url: value },
        { signal: controller.signal, timeout: 125000 },
      );
      if (!controller.signal.aborted) setResult(data);
    } catch (error) {
      if (!controller.signal.aborted) toast.error(displayError(error, locale));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="preview-title"
      className="flex flex-col gap-8 scroll-mt-24"
      id="preview"
      tabIndex={-1}
    >
      <div className="flex max-w-2xl flex-col gap-2">
        <span className="type-eyebrow text-brand">
          {en ? 'LIVE INSPECTION' : '公开链接即刻试解析'}
        </span>
        <h2 className="type-section" id="preview-title">
          <span className="text-foreground">
            {en ? 'Public Douyin video.' : '抖音公开视频解析。'}
          </span>{' '}
          <span className="text-muted-foreground">
            {en
              ? 'Test the same media runner before signing in.'
              : '登录前即可体验与工作台相同的真实媒体探测。'}
          </span>
        </h2>
      </div>

      <div className="overflow-hidden rounded-2xl">
        <StarBorder
          as="div"
          backgroundColor="var(--card)"
          borderColor="var(--border)"
          className="w-full"
          color={isLight ? '#5e6ad2' : '#7170ff'}
          duration={8}
          glow={0.25}
          hover="reveal"
          radius={16}
          stars={1}
          theme={isLight ? 'light' : 'dark'}
          thickness={1}
        >
          <Card className="w-full rounded-2xl border-0 bg-transparent shadow-none">
            <CardHeader className="border-b border-border/80 pb-4">
              <CardTitle className="flex items-center gap-2">
                {busy || result ? (
                  <StatusMark
                    color="var(--brand)"
                    doneColor="var(--success)"
                    label={
                      busy
                        ? en
                          ? 'Inspecting link…'
                          : '正在解析链接…'
                        : en
                          ? 'Formats resolved'
                          : '格式解析完成'
                    }
                    size={16}
                    status={busy ? 'running' : 'done'}
                  />
                ) : (
                  <span>{en ? 'Ready for public URL' : '准备就绪'}</span>
                )}
              </CardTitle>
              <CardDescription>
                {en
                  ? 'Paste a public Douyin share text or run the sample link to inspect available formats.'
                  : '粘贴公开抖音分享文案或点击示例链接，返回标题、封面、时长与可用清晰度，不创建下载任务。'}
              </CardDescription>
              <CardAction>
                <Button
                  disabled={busy}
                  onClick={() => void inspect(exampleUrl)}
                  size="sm"
                  variant="secondary"
                >
                  <SparkleIcon aria-hidden data-icon="inline-start" />
                  {en ? 'Inspect sample link' : '解析示例链接'}
                </Button>
              </CardAction>
            </CardHeader>

            <CardContent className="flex flex-col gap-5">
              <LinkDownloadForm
                busy={busy}
                disabled={busy}
                hasResult={Boolean(result)}
                invalid={false}
                onInspect={() => void inspect(url)}
                onUrlChange={(value) => {
                  setUrl(value);
                  setResult(null);
                }}
                url={url}
              />

              {result ? (
                <>
                  <Separator />
                  <article
                    aria-live="polite"
                    className="flex flex-col items-start gap-5 rounded-xl border border-border bg-surface/60 p-4 sm:flex-row sm:p-5"
                  >
                    {result.thumbnail ? (
                      <Image
                        alt={en ? 'Original cover' : '原视频封面'}
                        className="w-24 shrink-0 rounded-lg border border-border object-cover shadow-xs sm:w-28"
                        height={144}
                        src={result.thumbnail}
                        unoptimized
                        width={108}
                      />
                    ) : null}
                    <div className="flex min-w-0 flex-1 flex-col gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="success">
                          {en ? 'Public clear stream' : '公开可用媒体'}
                        </Badge>
                        <Badge variant="outline">
                          {formatDuration(result.duration_seconds)}
                        </Badge>
                        <Badge variant="secondary">
                          {result.formats.length}
                          {en ? ' formats' : ' 种格式'}
                        </Badge>
                      </div>

                      <a
                        className="focus-ring inline-flex w-fit items-center gap-1.5 break-words text-base font-medium text-foreground hover:underline"
                        href={result.source_url}
                        rel="noreferrer"
                        target="_blank"
                      >
                        {result.title}
                        <ArrowUpRightIcon
                          aria-hidden
                          className="size-4 shrink-0 text-muted-foreground"
                        />
                      </a>

                      <ul className="flex flex-wrap gap-1.5">
                        {result.formats.map((format) => (
                          <li key={format}>
                            <Badge className="font-mono" variant="outline">
                              {format}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </article>
                </>
              ) : null}
            </CardContent>
          </Card>
        </StarBorder>
      </div>
    </section>
  );
}
