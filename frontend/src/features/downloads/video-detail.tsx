'use client';

import { useEffect, useState } from 'react';
import { ListChecks } from 'lucide-react';
import { statusApiDownloadsJobIdGet } from '@/api/generated/statusApiDownloadsJobIdGet';
import { RequestError } from '@/api/request';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogClose,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  SaveFile,
  deliveryMessages,
  type Delivery,
} from '@/components/save-file';
import { fileDuration, fileSize, validFile } from '@/lib/media';
import { jobPattern } from './contract';
import { RecentDownloads, videoTitle } from './recent-downloads';
import type { useDownload } from './use-download';
import type { useRecentDownloads } from './use-recent-downloads';

type Props = {
  id: string;
  history: ReturnType<typeof useRecentDownloads>;
  showHistory: boolean;
  lookup: ReturnType<typeof useDownload>;
  onSelect: () => void;
  onExit: () => void;
};

export function VideoDetail({
  id,
  history,
  showHistory,
  lookup,
  onSelect,
  onExit,
}: Props) {
  const { items, retry } = history;
  const current = items?.find((row) => row.id === id);
  const [older, setOlder] = useState<FramefetchApi.FileSummary | null>();
  const [delivery, setDelivery] = useState<Delivery>('idle');
  const [confirm, setConfirm] = useState(false);
  const [playbackError, setPlaybackError] = useState(false);
  const valid = jobPattern.test(id);
  const title = current ? videoTitle(current) : '视频详情';
  const file = current?.result ?? older;
  const src = '/api/downloads/' + id + '/file';
  const pending = showHistory && items === undefined;
  useEffect(() => {
    const root = document.getElementById('content');
    root?.focus({ preventScroll: true });
    root?.scrollIntoView({ block: 'start' });
  }, [id]);
  useEffect(() => {
    const previous = document.title;
    document.title = title + ' · 帧取 Framefetch';
    return () => {
      document.title = previous;
    };
  }, [title]);
  // A bookmarked download may have fallen outside the latest four.
  useEffect(() => {
    if (!valid || current || pending) return;
    const controller = new AbortController();
    const { signal } = controller;
    statusApiDownloadsJobIdGet({ job_id: id }, { signal })
      .then((job) => {
        if (!signal.aborted)
          setOlder(
            job.id === id && job.status === 'completed' && validFile(job.result)
              ? job.result
              : null,
          );
      })
      .catch((error) => {
        if (signal.aborted) return;
        if (error instanceof RequestError && error.status === 401) onExit();
        else setOlder(null);
      });
    return () => controller.abort();
  }, [id, valid, current, pending, onExit]);

  if (!valid || file === null)
    return (
      <Alert>
        <AlertDescription>
          未找到可播放的成品，请返回工作台核对任务编号。
          <Button variant="ghost" asChild>
            <a href="/workspace">返回工作台</a>
          </Button>
        </AlertDescription>
      </Alert>
    );
  if (!file)
    return (
      <Skeleton
        role="status"
        aria-label="正在加载视频"
        className="aspect-video max-w-[904px]"
      />
    );
  function openTask() {
    if (!lookup.job && lookup.input.trim() && lookup.input.trim() !== id)
      setConfirm(true);
    else onSelect();
  }

  const others = items?.filter((row) => row.id !== id);
  const meta = [
    current?.platform,
    current &&
      new Date(current.accepted_at).toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
    fileDuration(file.duration).replace(/^00:/, ''),
  ]
    .filter(Boolean)
    .join('　·　');
  return (
    <div
      className={
        showHistory && (others?.length || items === null)
          ? 'grid min-w-0 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_min(30%,340px)] lg:gap-9'
          : 'mx-auto w-full max-w-[960px] min-w-0'
      }
    >
      <article className="min-w-0">
        <h1 className="text-lg leading-snug font-semibold wrap-anywhere sm:text-2xl">
          {title}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground tabular-nums">
          {meta}
        </p>
        <video
          aria-label={title}
          className="mt-5 aspect-video w-full rounded-xl bg-black object-contain"
          controls
          playsInline
          autoPlay
          preload="metadata"
          poster={
            current?.poster
              ? 'data:image/jpeg;base64,' + current.poster
              : undefined
          }
          src={src + '?preview=1'}
          onError={() => setPlaybackError(true)}
          onPlaying={() => setPlaybackError(false)}
        />
        {playbackError && (
          <Alert className="mt-3">
            <AlertDescription>
              视频暂时无法播放，请检查连接或保存 MP4 后观看。
            </AlertDescription>
          </Alert>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <div className="shrink-0">
            <SaveFile
              src={src}
              delivery={delivery}
              setDelivery={setDelivery}
              refreshing={false}
              onExit={onExit}
              onRefresh={openTask}
            />
          </div>
          <Button variant="ghost" size="lg" onClick={openTask}>
            <ListChecks data-icon="inline-start" />
            查看任务
          </Button>
          <p className="text-sm text-muted-foreground tabular-nums max-sm:basis-full sm:ml-auto">
            MP4　·　{file.width} × {file.height}　·　{fileSize(file.size)}
          </p>
        </div>
        {delivery !== 'idle' && (
          <p role="status" className="mt-2 text-sm text-muted-foreground">
            {deliveryMessages[delivery]}
          </p>
        )}
      </article>
      {showHistory && (
        <RecentDownloads
          compact
          items={items === null ? null : others}
          retry={retry}
        />
      )}
      <Dialog open={confirm} onOpenChange={setConfirm}>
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
            <Button onClick={onSelect}>替换并查看</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
