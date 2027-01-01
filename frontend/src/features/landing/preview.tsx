import Image from 'next/image';
import { CheckCircle2, Download, LayoutGrid, Link2 } from 'lucide-react';
import { Brand } from '@/components/brand';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@/components/ui/input-group';
import { Separator } from '@/components/ui/separator';
import { Tabs } from '@/components/ui/tabs';
import { WorkspaceNav } from '@/features/downloads/workspace-nav';
import { PreviewDepth } from './reveal';

export function WorkspacePreview() {
  return (
    <div role="img" aria-label="工作台示例。粘贴链接后，文件就绪时可保存 MP4。">
      <PreviewDepth>
        <div
          inert
          aria-hidden="true"
          className="overflow-hidden rounded-2xl border border-border/90 bg-card shadow-[0_16px_48px_-24px_rgba(0,0,0,0.22)] select-none dark:shadow-[0_20px_60px_-24px_rgba(0,0,0,0.75)]"
        >
          <header className="flex h-14 items-center justify-between gap-4 border-b border-border/80 bg-background/85 px-5 max-sm:px-4">
            <Brand preview />
            <div className="max-sm:hidden">
              <Tabs defaultValue="create">
                <WorkspaceNav />
              </Tabs>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="font-normal">
                示例
              </Badge>
              <span className="inline-flex size-8 items-center justify-center rounded-md border border-border/80 text-muted-foreground max-sm:hidden">
                <LayoutGrid className="size-3.5" />
              </span>
            </div>
          </header>

          <div className="mx-auto flex max-w-[720px] flex-col gap-8 px-7 pt-14 pb-12 max-sm:gap-6 max-sm:px-5 max-sm:py-8">
            <div className="flex flex-col items-center gap-2 text-center">
              <h3 className="text-2xl font-semibold tracking-[-0.03em] max-sm:text-xl">
                视频下载
              </h3>
              <p className="text-sm text-muted-foreground">
                粘贴公开视频链接，获取已校验的本地 MP4。
              </p>
              <div className="mt-4 flex w-full items-center gap-2.5 max-sm:flex-col">
                <InputGroup className="h-12 rounded-xl border-input/70 bg-background px-2">
                  <InputGroupInput
                    placeholder="粘贴视频链接"
                    readOnly
                    aria-label="视频链接示例"
                  />
                  <InputGroupAddon>
                    <Link2 />
                  </InputGroupAddon>
                </InputGroup>
                <Button
                  size="action"
                  variant="secondary"
                  className="rounded-xl max-sm:w-full"
                  disabled
                >
                  开始下载
                </Button>
              </div>
            </div>

            <div className="flex items-center gap-4 rounded-xl border border-border/80 bg-muted/40 p-4 max-sm:gap-3">
              <Image
                src="/sample.webp"
                alt=""
                unoptimized
                width="128"
                height="72"
                className="aspect-video w-28 rounded-lg object-cover max-sm:w-16"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <CheckCircle2 className="size-4 text-success" />
                  文件已就绪
                </div>
                <span className="font-mono text-xs text-muted-foreground">
                  MP4
                  <span className="max-sm:hidden">
                    {' '}
                    · 1920 × 1080 · 03:26
                  </span>{' '}
                  · 86.4 MB
                </span>
              </div>
              <Button size="lg" className="max-sm:hidden">
                保存 MP4
                <Download data-icon="inline-end" />
              </Button>
            </div>
          </div>

          <Separator />
          <div className="flex h-10 items-center justify-between bg-background/70 px-5 text-xs text-muted-foreground max-sm:px-4">
            <span>自动刷新 · 开启</span>
            <span className="max-sm:hidden">极简模式 · 公开单条视频</span>
          </div>
        </div>
      </PreviewDepth>
    </div>
  );
}
