'use client';

import { fileDuration, fileSize, validFile } from '@/lib/media';
import { useEffect, useState } from 'react';
import Image from 'next/image';
import { Play } from 'lucide-react';
import { recentApiDownloadsGet } from '@/api/generated/recentApiDownloadsGet';
import { RequestError } from '@/api/request';
import SpotlightCard from '@/components/react-bits/SpotlightCard';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardTitle, CardDescription } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogFooter,
  DialogDescription,
  DialogClose,
} from '@/components/ui/dialog';

import type { useDownload } from './use-download';
import { jobPattern } from './contract';

type Item = FramefetchApi.RecentDownload;
type Download = ReturnType<typeof useDownload>;
export function RecentDownloads({
  active,
  current,
  lookup,
  onExit,
  onSelect,
}: {
  active: boolean;
  current: Download['job'];
  lookup: Download;
  onExit: () => void;
  onSelect: (id: string) => void;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [preview, setPreview] = useState<Item>();
  const [pending, setPending] = useState<string>();
  const id = current?.id;
  const terminal =
    current?.status === 'completed' || current?.status === 'failed';
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    recentApiDownloadsGet({ signal })
      .then((rows) => {
        if (signal.aborted) return;
        if (
          !Array.isArray(rows) ||
          rows.length > 4 ||
          rows.some(
            (row) =>
              !jobPattern.test(row.id) ||
              row.format !== 'MP4' ||
              !validFile(row.result) ||
              !Number.isFinite(Date.parse(row.accepted_at)),
          )
        )
          throw Error('Invalid history');
        setItems(rows);
        setFailed(false);
      })
      .catch((error) => {
        if (signal.aborted) return;
        if (error instanceof RequestError && error.status === 401) {
          onExit();
          return;
        }
        setItems([]);
        setFailed(true);
      });
    return () => controller.abort();
  }, [active, id, terminal, retry, onExit]);
  if (failed)
    return (
      <Alert className="border-0">
        <AlertDescription>
          最近下载加载失败
          <Button variant="ghost" onClick={() => setRetry((n) => n + 1)}>
            重试
          </Button>
        </AlertDescription>
      </Alert>
    );
  if (!active || !items.length) return null;
  return (
    <section aria-label="最近下载" className="min-w-0">
      <h2 className="text-base font-semibold">最近下载</h2>
      <div className="mt-4 grid snap-x auto-cols-[min(76vw,300px)] grid-flow-col gap-5 overflow-x-auto pb-3 md:auto-cols-[calc((100%-60px)/4)]">
        {items.map((item) => {
          const title =
            item.title ||
            (item.platform ?? '视频') +
              ' · ' +
              new Date(item.accepted_at).toLocaleDateString('zh-CN');
          const file = item.result;
          return (
            <Card
              key={item.id}
              className="group relative min-w-0 snap-start gap-1 rounded-none bg-transparent py-0 ring-0 shadow-none"
            >
              <SpotlightCard
                className="mb-2 aspect-video w-full shrink-0 rounded-xl"
                spotlightColor="var(--signal)"
                spotlightSize={180}
                intensity={0.16}
                borderGlow={0}
                proximity={0}
                ambient={false}
                flare={false}
                grain={0}
              >
                {item.poster ? (
                  <Image
                    unoptimized
                    fill
                    alt=""
                    src={'data:image/jpeg;base64,' + item.poster}
                    className="object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-105"
                  />
                ) : (
                  <video
                    aria-hidden="true"
                    muted
                    playsInline
                    preload="metadata"
                    src={
                      '/api/downloads/' +
                      item.id +
                      '/file?preview=1#t=' +
                      file.duration * 0.38
                    }
                    className="absolute inset-0 size-full object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-105"
                  />
                )}{' '}
                <div className="absolute inset-0 bg-linear-to-t from-black/40 via-transparent to-transparent group-hover:from-black/60" />
                <Play
                  aria-hidden
                  className="absolute top-1/2 left-1/2 size-9 -translate-1/2 fill-white text-white opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                />
                <span className="absolute right-2 bottom-2 rounded bg-black/60 px-1.5 py-0.5 text-xs text-white tabular-nums">
                  {fileDuration(file.duration).replace(/^00:/, '')}
                </span>
              </SpotlightCard>
              <CardTitle className="line-clamp-2 min-h-[2lh] text-[15px] leading-snug font-medium wrap-anywhere">
                {title}
              </CardTitle>
              <CardDescription className="text-xs leading-5 tabular-nums">
                {item.format} · {file.width}×{file.height} ·{' '}
                {fileSize(file.size)}
              </CardDescription>
              <Button
                variant="ghost"
                aria-label={'播放 ' + title}
                className="absolute inset-0 z-10 h-full w-full rounded-xl hover:bg-transparent focus-visible:ring-inset dark:hover:bg-transparent"
                onClick={() => setPreview(item)}
              />
            </Card>
          );
        })}
      </div>
      <Dialog
        open={!!preview}
        onOpenChange={(open) => {
          if (!open) setPreview(undefined);
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="pr-6 wrap-anywhere">
              {preview?.title || '视频预览'}
            </DialogTitle>
            <DialogDescription>
              {preview &&
                [
                  preview.platform,
                  preview.format,
                  preview.result.width + '×' + preview.result.height,
                  fileSize(preview.result.size),
                ]
                  .filter(Boolean)
                  .join(' · ')}
            </DialogDescription>
          </DialogHeader>
          {preview && (
            <video
              controls
              playsInline
              autoPlay
              className="max-h-[60dvh] w-full rounded-lg bg-black"
              src={'/api/downloads/' + preview.id + '/file?preview=1'}
            />
          )}
          <DialogFooter>
            <Button
              onClick={() => {
                if (!preview) return;
                setPreview(undefined);
                if (
                  !lookup.job &&
                  lookup.input.trim() &&
                  lookup.input.trim() !== preview.id
                )
                  setPending(preview.id);
                else onSelect(preview.id);
              }}
            >
              查看任务
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!pending}
        onOpenChange={(open) => {
          if (!open) setPending(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>替换查询编号？</DialogTitle>
            <DialogDescription>
              查询页已有其他编号。继续将使用所选记录的编号。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">取消</Button>
            </DialogClose>
            <Button
              onClick={() => {
                if (pending) onSelect(pending);
                setPending(undefined);
              }}
            >
              替换并查看
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
