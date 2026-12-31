import Image from 'next/image';
import { CheckCircle2, Download, Link2 } from 'lucide-react';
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
          className="overflow-hidden rounded-2xl border bg-card select-none"
        >
          <header className="flex h-16 items-center justify-between gap-6 px-6 max-sm:h-14 max-sm:px-4 sm:justify-start">
            <Brand preview />
            <div className="max-sm:hidden">
              <Tabs defaultValue="create">
                <WorkspaceNav />
              </Tabs>
            </div>
            <Badge variant="secondary" className="ml-auto">
              示例
            </Badge>
          </header>
          <Separator />
          <div className="mx-auto flex max-w-[850px] flex-col gap-9 px-7 pt-12 pb-14 max-sm:gap-6 max-sm:px-5 max-sm:py-7">
            <div className="flex flex-col gap-2">
              <h3 className="text-2xl font-semibold tracking-tight">
                新建下载
              </h3>
              <p className="text-sm text-muted-foreground">
                仅支持有权保存的单条公开视频链接。
              </p>
              <div className="mt-3 flex items-center gap-3 max-sm:flex-col">
                <InputGroup className="h-12 px-2">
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
                  className="max-sm:w-full"
                  disabled
                >
                  开始下载
                </Button>
              </div>
            </div>
            <Separator />
            <div className="flex items-center gap-5 max-sm:gap-3">
              <Image
                src="/sample.webp"
                alt=""
                unoptimized
                width="128"
                height="72"
                className="aspect-video w-32 rounded-lg object-cover max-sm:w-16"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="size-4 text-success" />
                  文件已就绪
                </div>
                <span className="font-mono text-[13px] text-muted-foreground max-sm:text-xs">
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
        </div>
      </PreviewDepth>
    </div>
  );
}
