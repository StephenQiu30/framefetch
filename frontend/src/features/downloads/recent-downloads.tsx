'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { ArrowUpRight, Film } from 'lucide-react';
import { recentApiDownloadsGet } from '@/api/generated/recentApiDownloadsGet';
import { RequestError } from '@/api/request';
import SpotlightCard from '@/components/react-bits/SpotlightCard';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardFooter,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogFooter,
  DialogDescription,
  DialogClose,
} from '@/components/ui/dialog';
import { TaskMark } from './task-mark';
import type { useDownload } from './use-download';
import { jobPattern } from './contract';

const FadeContent = dynamic(
  () =>
    import('@/components/react-bits/FadeContent').catch(() => ({
      default: () => null,
    })),
  { ssr: false },
);
type Item = FramefetchApi.RecentDownload;
type Download = ReturnType<typeof useDownload>;
const labels = {
  queued: '排队中',
  running: '处理中',
  completed: '文件已就绪',
  failed: '下载失败',
};
const marks = {
  queued: 'pending',
  running: 'running',
  completed: 'done',
  failed: 'failed',
} as const;
const date = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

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
              !Object.hasOwn(labels, row.status) ||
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
  if (!items.length) return null;
  return (
    <section aria-label="最近下载" className="mt-2 min-w-0">
      <h2 className="text-sm font-medium">最近下载</h2>
      <div className="mt-3 grid snap-x auto-cols-[200px] grid-flow-col gap-3 overflow-x-auto pb-3 min-[884px]:auto-cols-[calc((100%-36px)/4)]">
        {items.map((item) => {
          const title = (item.platform ?? '视频') + ' · ' + item.id.slice(-8);
          const state =
            current?.id === item.id &&
            current.status === 'running' &&
            item.status === 'queued'
              ? current.status
              : item.status;
          return (
            <SpotlightCard
              key={item.id}
              className="snap-start"
              spotlightColor="var(--signal)"
              spotlightSize={180}
              intensity={0.16}
              borderGlow={0}
              proximity={0}
              ambient={false}
              flare={false}
              grain={0}
            >
              <FadeContent
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 -z-10 bg-linear-to-br from-foreground/5 to-transparent motion-reduce:hidden"
                trigger="mount"
                effect="focus"
                blur={3}
                duration={180}
              />
              <Card className="h-full gap-2 bg-transparent ring-0 shadow-none">
                <CardHeader>
                  <CardDescription className="flex items-center gap-2">
                    <Film aria-hidden="true" className="size-4" />
                    <time dateTime={item.accepted_at}>
                      {date.format(new Date(item.accepted_at))}
                    </time>
                  </CardDescription>
                  <CardTitle className="mt-1 truncate" title={title}>
                    {title}
                  </CardTitle>
                </CardHeader>
                <CardFooter className="mt-auto justify-between border-0 bg-transparent py-1">
                  <span className="flex items-center gap-1 text-xs">
                    {active && <TaskMark status={marks[state]} />}
                    {labels[state]}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="min-h-11"
                    aria-label={'查看 ' + title}
                    onClick={() => {
                      if (
                        !lookup.job &&
                        lookup.input.trim() &&
                        lookup.input.trim() !== item.id
                      )
                        setPending(item.id);
                      else onSelect(item.id);
                    }}
                  >
                    查看
                    <ArrowUpRight data-icon="inline-end" />
                  </Button>
                </CardFooter>
              </Card>
            </SpotlightCard>
          );
        })}
      </div>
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
