'use client';

import Image from 'next/image';
import { fileDuration, fileSize } from '@/lib/media';
import { Play } from 'lucide-react';
import SpotlightCard from '@/components/react-bits/SpotlightCard';
import { Button } from '@/components/ui/button';
import { Card, CardTitle, CardDescription } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Item,
  ItemContent,
  ItemGroup,
  ItemTitle,
  ItemDescription,
} from '@/components/ui/item';

type Video = FramefetchApi.RecentDownload;

export function videoTitle(item: Video) {
  return (
    item.title ||
    (item.platform ?? '视频') +
      ' · ' +
      new Date(item.accepted_at).toLocaleDateString('zh-CN')
  );
}

export function videoUrl(id: string) {
  return '/workspace?video=' + encodeURIComponent(id);
}

function Cover({ item }: { item: Video }) {
  return (
    <>
      {' '}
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
            item.result.duration * (item.result.duration < 60 ? 0.46 : 0.38)
          }
          className="absolute inset-0 size-full object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-105"
        />
      )}
      <div className="absolute inset-0 bg-linear-to-t from-black/40 via-transparent to-transparent group-hover:from-black/60" />
      <Play
        aria-hidden
        className="absolute top-1/2 left-1/2 size-9 -translate-1/2 fill-white text-white opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
      />
      <span className="absolute right-2 bottom-2 rounded bg-black/60 px-1.5 py-0.5 text-xs text-white tabular-nums">
        {fileDuration(item.result.duration).replace(/^00:/, '')}
      </span>
    </>
  );
}

export function RecentDownloads({
  items,
  retry,
  compact = false,
}: {
  items: Video[] | null | undefined;
  retry: () => void;
  compact?: boolean;
}) {
  if (items === null)
    return (
      <Alert>
        <AlertDescription>
          最近下载加载失败
          <Button variant="ghost" onClick={retry}>
            重试
          </Button>
        </AlertDescription>
      </Alert>
    );
  if (!items?.length) return null;
  return (
    <section aria-label="最近下载" className="min-w-0">
      <h2 className="text-base font-semibold">最近下载</h2>
      <ItemGroup
        className={
          compact
            ? 'mt-5 gap-5'
            : 'mt-4 grid snap-x auto-cols-[min(76vw,300px)] grid-flow-col gap-5 overflow-x-auto pb-3 md:auto-cols-[calc((100%-60px)/4)]'
        }
      >
        {items.map((item) => {
          const title = videoTitle(item);
          const file = item.result;
          const specs =
            item.format +
            ' · ' +
            file.width +
            '×' +
            file.height +
            ' · ' +
            fileSize(file.size);
          const link = {
            href: videoUrl(item.id),
            'aria-label': '播放 ' + title,
            onClick: (event: React.MouseEvent<HTMLAnchorElement>) => {
              if (
                event.ctrlKey ||
                event.metaKey ||
                event.altKey ||
                event.shiftKey ||
                event.button !== 0
              )
                return;
              event.preventDefault();
              window.history.pushState(null, '', videoUrl(item.id));
            },
          };
          if (compact)
            return (
              <Item
                key={item.id}
                asChild
                className="group flex-nowrap items-start gap-3 border-0 p-0"
              >
                <a {...link}>
                  <div className="relative aspect-video w-[40%] shrink-0 overflow-hidden rounded-lg bg-muted">
                    <Cover item={item} />
                  </div>
                  <ItemContent className="min-w-0 gap-1.5">
                    <ItemTitle className="line-clamp-2 min-h-[2lh] w-full wrap-anywhere">
                      {title}
                    </ItemTitle>
                    <ItemDescription className="text-xs tabular-nums">
                      {specs}
                    </ItemDescription>
                  </ItemContent>
                </a>
              </Item>
            );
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
                <Cover item={item} />
              </SpotlightCard>
              <CardTitle className="line-clamp-2 min-h-[2lh] text-[15px] leading-snug font-medium wrap-anywhere">
                {title}
              </CardTitle>
              <CardDescription className="text-xs leading-5 tabular-nums">
                {specs}
              </CardDescription>
              <Button
                variant="ghost"
                asChild
                className="absolute inset-0 z-10 h-full w-full rounded-xl hover:bg-transparent focus-visible:ring-inset dark:hover:bg-transparent"
              >
                <a {...link} />
              </Button>
            </Card>
          );
        })}
      </ItemGroup>
    </section>
  );
}
