'use client';

import { useEffect, useRef, useState } from 'react';
import { FileVideo, FolderOpen, RefreshCw, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  SaveFile,
  deliveryMessages,
  type Delivery,
} from '@/components/save-file';
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { fileDuration, fileSize } from '@/lib/media';
import type { ImportReceipt } from './client';
import { useImports } from './use-imports';

function Preview({ file, active }: { file: File; active: boolean }) {
  const player = useRef<HTMLVideoElement>(null);
  const [info, setInfo] = useState('正在读取本地预览…');
  useEffect(() => {
    const video = player.current!;
    const url = URL.createObjectURL(file);
    video.src = url;
    return () => {
      video.pause();
      video.removeAttribute('src');
      URL.revokeObjectURL(url);
    };
  }, [file]);
  useEffect(() => {
    if (!active) player.current?.pause();
  }, [active]);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <video
        ref={player}
        className="aspect-video w-full rounded-lg bg-black object-contain"
        controls
        playsInline
        preload="metadata"
        aria-label="所选视频的本地预览"
        onLoadedMetadata={({ currentTarget: v }) => {
          if (v.videoWidth && Number.isFinite(v.duration))
            setInfo(
              v.videoWidth +
                ' × ' +
                v.videoHeight +
                ' · ' +
                fileDuration(v.duration),
            );
          else setInfo('无法读取画面，请先核对本地文件。');
        }}
        onError={() => setInfo('浏览器无法预览。请先在本地核对视频。')}
      />
      <div className="min-w-0">
        <p className="truncate font-medium">{file.name}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {fileSize(file.size)} · {info}
        </p>
      </div>
    </div>
  );
}

function description(item: ImportReceipt) {
  switch (item.status) {
    case 'ready':
      return (
        item.result &&
        fileDuration(item.result.duration) +
          ' · ' +
          item.result.width +
          ' × ' +
          item.result.height +
          ' · ' +
          Number(item.fps?.toFixed(2)) +
          ' fps' +
          (item.audio ? ' · 有音轨' : ' · 无音轨')
      );
    case 'uploading':
      return '重新选择同一文件并确认，可在 24 小时内续传。';
    case 'queued':
      return '等待文件校验';
    case 'checking':
      return '正在检查音画和存储完整性';
    case 'failed':
      switch (item.error) {
        case 'expired':
          return '导入已过期，请重新选择文件。';
        case 'storage_failed':
          return '存储暂时不可用，请稍后重新导入。';
        case 'object_mismatch':
          return '文件校验不一致，请重新导入。';
        case 'content_protected':
          return '不支持受保护的文件。';
        default:
          return '未通过校验，请核对 MP4 的视频轨道和完整性。';
      }
  }
}

function Material({
  item,
  disabled,
  remove,
  partBytes,
  onExit,
  refresh,
}: {
  item: ImportReceipt;
  disabled: boolean;
  remove: () => void;
  partBytes: number;
  onExit: () => void;
  refresh: () => void;
}) {
  const [delivery, setDelivery] = useState<Delivery>('idle');
  const ready = item.status === 'ready';
  const action = ready
    ? '删除素材'
    : item.status === 'failed'
      ? '移除记录'
      : '取消导入';
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-4">
      <div className="flex min-w-0 items-start gap-3">
        <FileVideo
          aria-hidden="true"
          className="mt-1 size-5 shrink-0 text-muted-foreground"
        />
        <div className="min-w-0">
          <p className="font-medium">
            {ready
              ? '本人提供'
              : item.status === 'failed'
                ? '导入失败'
                : '导入中'}{' '}
            · MP4 · {item.id.slice(0, 8)}
          </p>
          <p className="mt-1 text-pretty text-muted-foreground">
            {item.status === 'uploading' &&
              fileSize(item.received * partBytes) + ' / '}
            {fileSize(item.size)} ·{' '}
            <span className={ready ? 'break-keep' : undefined}>
              {description(item)}
            </span>
          </p>
          {ready && delivery !== 'idle' && (
            <p
              className="mt-1 text-sm text-pretty text-muted-foreground"
              role="status"
            >
              {deliveryMessages[delivery]}
            </p>
          )}
        </div>
      </div>
      <div className="grid auto-cols-max grid-flow-col items-center gap-2 max-sm:ml-8">
        {ready && (
          <SaveFile
            src={'/api/imports/' + item.id + '/file'}
            label="领取 MP4"
            delivery={delivery}
            setDelivery={setDelivery}
            onExit={onExit}
            onRefresh={refresh}
            refreshing={disabled}
          />
        )}
        <Dialog>
          <DialogTrigger asChild>
            <Button
              variant="ghost"
              size="lg"
              disabled={disabled}
              className="text-muted-foreground max-sm:h-11"
            >
              {action}
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{action}？</DialogTitle>
              <DialogDescription>
                {ready
                  ? '将删除此工作台中的这份私人素材，无法撤销。'
                  : '将清除这次导入记录和未完成的分片。'}
                本地原件和链接下载任务不受影响。
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline">保留</Button>
              </DialogClose>
              <DialogClose asChild>
                <Button
                  variant="destructive"
                  onClick={remove}
                  disabled={disabled}
                >
                  确认{action}
                </Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </li>
  );
}

export function ImportPanel({
  active,
  autoRefresh,
  onExit,
}: {
  active: boolean;
  autoRefresh: boolean;
  onExit: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const model = useImports(active, autoRefresh, onExit);
  const { library, file, progress, busy, syncError } = model;
  return (
    <div className="flex min-w-0 flex-col gap-8 max-sm:gap-6">
      <section aria-labelledby="import-title" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1
              id="import-title"
              className="text-2xl font-semibold tracking-tight max-sm:text-xl"
            >
              导入本地视频
            </h1>
            <p className="mt-2 text-sm text-pretty text-muted-foreground">
              选择有权保存的 MP4，确认前仅在本机预览。
            </p>
            {library && (
              <p className="mt-1 text-sm text-muted-foreground">
                单文件上限 {fileSize(library.max_bytes)}，可用空间{' '}
                {fileSize(library.available_bytes)}。
              </p>
            )}
          </div>
          <input
            type="file"
            accept=".mp4,video/mp4"
            hidden
            ref={input}
            aria-label="选择本地 MP4"
            onChange={({ currentTarget: element }) => {
              const selected = element.files?.[0];
              element.value = '';
              if (selected) void model.choose(selected);
            }}
          />
          <Button
            size="action"
            variant={file ? 'outline' : 'default'}
            className="max-sm:w-full"
            disabled={!library || !!syncError || busy}
            onClick={() => input.current?.click()}
          >
            <FolderOpen data-icon="inline-start" />
            {file ? '更换文件' : '选择 MP4'}
          </Button>
        </div>
        {file && (
          <Card className="gap-0 p-5">
            <div className="grid min-w-0 items-center gap-6 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <Preview
                key={file.name + file.lastModified}
                file={file}
                active={active}
              />
              <div className="flex flex-col items-start gap-5">
                <div>
                  <h2 className="text-lg font-semibold">保存到我的素材</h2>
                  <p className="mt-2 text-muted-foreground">
                    文件会单独校验，只供本人领取。导入不会改写原链接的下载结果。
                  </p>
                </div>
                <Label className="items-start gap-2.5 leading-5">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-primary"
                    checked={model.confirmed}
                    disabled={busy}
                    onChange={(e) =>
                      model.setConfirmed(e.currentTarget.checked)
                    }
                  />
                  我有权保存和处理这份视频
                </Label>
                {progress ? (
                  <div className="w-full">
                    <p role="status">
                      {progress.phase === 'hash' ? '正在核对文件' : '正在上传'}{' '}
                      · {Math.floor((100 * progress.bytes) / file.size)}%
                    </p>
                    <progress
                      className="mt-1 h-2 w-full accent-primary"
                      value={progress.bytes}
                      max={file.size}
                      aria-label="导入进度"
                    />
                    <Button
                      className="mt-3"
                      variant="outline"
                      onClick={model.pause}
                    >
                      暂停传输
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="action"
                      onClick={model.submit}
                      disabled={!model.confirmed || !!syncError || busy}
                    >
                      确认导入
                      <Upload data-icon="inline-end" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="lg"
                      onClick={model.clear}
                      disabled={busy}
                    >
                      取消选择
                      <X data-icon="inline-end" />
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </Card>
        )}
        {model.message && (
          <p className="text-sm" role="status">
            {model.message}
          </p>
        )}
      </section>
      <Card className="gap-0 py-0">
        <CardHeader className="items-center border-b px-4 py-3 sm:px-6">
          <CardTitle>
            <h2>我的素材</h2>
          </CardTitle>
          <CardAction>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => void model.load()}
            >
              刷新列表
              <RefreshCw data-icon="inline-end" />
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="px-4 sm:px-6" aria-live="polite">
          {syncError ? (
            <p role="alert" className="py-5 text-caution">
              {syncError}
            </p>
          ) : library?.items.length ? (
            <ul className="divide-y">
              {library.items.map((item) => (
                <Material
                  key={item.id}
                  item={item}
                  partBytes={library.part_bytes}
                  disabled={busy}
                  remove={() => model.remove(item)}
                  onExit={onExit}
                  refresh={model.load}
                />
              ))}
            </ul>
          ) : (
            <p className="py-8 text-sm text-muted-foreground">
              {library
                ? '暂无素材。导入后可在这里查看校验结果和领取文件。'
                : '正在读取素材…'}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
