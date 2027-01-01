import { BookOpen, Copy, Download, Link2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';

export const downloadSteps = [
  {
    Icon: Link2,
    title: '粘贴链接',
    text: '选择你有权保存的单条公开视频。',
    detail:
      '在「新建下载」里粘贴链接或只含一条链接的分享文案。核对地址后点击「开始下载」。请勿提交带有登录凭据的地址。',
  },
  {
    Icon: Copy,
    title: '保留任务编号',
    text: '复制任务编号，离开页面后也能回来查询。',
    detail:
      '提交后复制任务编号。离开页面后，在「查询任务」里粘贴编号即可查看进度。暂时失联时，请先用原编号查询。',
  },
  {
    Icon: Download,
    title: '保存文件',
    text: '文件就绪后，将 MP4 保存到你的设备。',
    detail:
      '停留在新建下载页，文件就绪后会尝试自动下载一次。浏览器未开始下载或你已离开页面时，可凭任务编号查询并点击「保存 MP4」，无需重新提交链接。',
  },
];

export function DownloadGuide({
  compact = false,
  footer = false,
}: {
  compact?: boolean;
  footer?: boolean;
}) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          variant={footer ? 'footer' : 'ghost'}
          size={compact ? 'icon-lg' : 'lg'}
          className={footer ? undefined : 'max-sm:size-11'}
          aria-label="使用指南"
        >
          {!footer && <BookOpen data-icon="inline-start" />}
          {footer
            ? '使用指南'
            : !compact && <span className="max-sm:hidden">使用指南</span>}
        </Button>
      </SheetTrigger>
      <SheetContent className="gap-6 overflow-y-auto overscroll-contain p-6 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className="gap-2 p-0">
          <SheetTitle>使用指南</SheetTitle>
          <SheetDescription>从一条公开链接到本地 MP4 文件。</SheetDescription>
        </SheetHeader>
        <Separator />
        <ItemGroup className="gap-7">
          {downloadSteps.map(({ Icon, title, detail }) => (
            <Item key={title} className="items-start gap-4 p-0" role="listitem">
              <ItemMedia variant="icon">
                <Icon />
              </ItemMedia>
              <ItemContent className="gap-2">
                <ItemTitle>{title}</ItemTitle>
                <ItemDescription className="line-clamp-none">
                  {detail}
                </ItemDescription>
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
        <Separator />
        <p className="text-sm leading-relaxed text-muted-foreground">
          请妥善保管任务编号。保存进度以浏览器下载列表为准。
        </p>
      </SheetContent>
    </Sheet>
  );
}
