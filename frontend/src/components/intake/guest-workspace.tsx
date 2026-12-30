'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { previewPublicVideo } from '@/api/inspections';
import { WorkspaceCard } from '@/components/layout/workspace-card';
import { Button } from '@/components/ui/button';
import { formatDuration } from '@/lib/format';
import { useLocale } from '@/lib/i18n/i18n-provider';
import { displayError } from '@/lib/request-error';
import { LinkDownloadForm } from './link-download-form';

export const exampleUrl = 'https://v.douyin.com/SAOR-qr2dcw/';

export function GuestWorkspace() {
  const locale = useLocale();
  const en = locale === 'en-US';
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
    <section id="preview" tabIndex={-1} aria-labelledby="preview-title">
      <WorkspaceCard>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="preview-title" className="font-medium text-lg">
            {en ? 'Public Douyin video' : '抖音公开视频解析'}
          </h2>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void inspect(exampleUrl)}
          >
            {en ? 'Inspect sample link' : '解析示例链接'}
          </Button>
        </div>
        <LinkDownloadForm
          busy={busy}
          disabled={busy}
          hasResult={!!result}
          invalid={false}
          onInspect={() => void inspect(url)}
          onUrlChange={(value) => {
            setUrl(value);
            setResult(null);
          }}
          url={url}
        />
        {result && (
          <article
            aria-live="polite"
            className="flex items-start gap-4 sm:gap-6"
          >
            {result.thumbnail && (
              <Image
                unoptimized
                src={result.thumbnail}
                width={108}
                height={144}
                alt={en ? 'Original cover' : '原视频封面'}
                className="w-20 rounded-lg sm:w-28"
              />
            )}
            <div className="min-w-0 space-y-3">
              <a
                href={result.source_url}
                target="_blank"
                rel="noreferrer"
                className="focus-ring block break-words font-medium hover:underline"
              >
                {result.title}
              </a>
              <p className="text-sm text-muted-foreground">
                {formatDuration(result.duration_seconds)} ·{' '}
                {result.formats.length}
                {en ? ' formats' : ' 种格式'}
              </p>
              <ul className="grid gap-x-8 gap-y-1 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
                {result.formats.map((format) => (
                  <li key={format}>{format}</li>
                ))}
              </ul>
            </div>
          </article>
        )}
      </WorkspaceCard>
    </section>
  );
}
