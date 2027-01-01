'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Brand } from '@/components/brand';
import { DownloadGuide } from '@/components/download-guide';
import SpotlightCard from '@/components/react-bits/SpotlightCard';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import styles from './site-footer.module.css';

const profile = 'https://github.com/StephenQiu30';
const repository = profile + '/framefetch';
const projects = ['CVory', 'Ripplesight', 'Glowloom'];
const subscribe = () => () => {};
const column =
  'flex flex-col items-start text-sm [&_h2]:mb-2 [&_h2]:font-medium';

function Wordmark() {
  return (
    <div aria-hidden="true" className={styles.wordmark}>
      <svg width="0" height="0" className="absolute">
        <defs>
          <clipPath id="framefetch-letters" clipPathUnits="objectBoundingBox">
            <text
              transform="scale(0.001 0.00625)"
              x="-6"
              y="166"
              textLength="1012"
              lengthAdjust="spacingAndGlyphs"
              fontWeight="800"
              fontSize="209"
              letterSpacing="-6"
            >
              Framefetch
            </text>
          </clipPath>
        </defs>
      </svg>
      <div className={styles.light}>
        <SpotlightCard
          className="absolute! inset-0 rounded-none! bg-transparent!"
          spotlightColor="var(--foreground)"
          intensity={0.48}
          spotlightSize={215}
          smoothing={0.38}
          softness={0.92}
          borderGlow={0}
          proximity={48}
          ambient={false}
          flare={false}
          grain={0}
        />
      </div>
    </div>
  );
}

export function SiteFooter({
  container,
  onLookup,
}: {
  container: string;
  onLookup?: () => void;
}) {
  const year = useSyncExternalStore(
    subscribe,
    () => String(new Date().getFullYear()),
    () => '',
  );
  return (
    <footer data-slot="footer" className="shrink-0 bg-muted/30">
      <Separator />
      <div className={cn(container, 'pt-10 sm:pt-14')}>
        <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-[2fr_1fr_1fr_1fr]">
          <div className="col-span-full md:col-span-1">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center"
              aria-label="返回帧取 Framefetch 首页"
            >
              <Brand preview />
            </Link>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              粘贴视频链接，
              <br className="hidden md:block" />
              保存为 MP4。
            </p>
          </div>
          <nav aria-label="下载帮助" className={column}>
            <h2>下载帮助</h2>
            <Button variant="footer" asChild>
              <Link
                href="/#steps"
                target={onLookup ? '_blank' : undefined}
                rel="noopener"
              >
                下载流程
              </Link>
            </Button>
            <DownloadGuide footer />
            {onLookup ? (
              <Button variant="footer" onClick={onLookup}>
                查询任务
              </Button>
            ) : (
              <Button variant="footer" asChild>
                <Link href="/workspace?tab=lookup" prefetch={false}>
                  查询任务
                </Link>
              </Button>
            )}
          </nav>
          <nav aria-label="开源社区" className={column}>
            <h2>开源社区</h2>
            <Button variant="footer" asChild>
              <a href={repository} target="_blank" rel="noopener noreferrer">
                GitHub
              </a>
            </Button>
            <Button variant="footer" asChild>
              <a
                href={repository + '/issues'}
                target="_blank"
                rel="noopener noreferrer"
              >
                反馈问题
              </a>
            </Button>
          </nav>
          <nav
            aria-label="友情链接"
            className={cn(column, 'col-span-full md:col-span-1')}
          >
            <h2>友情链接</h2>
            <div className="flex w-full flex-wrap justify-between gap-x-3 md:flex-col">
              {projects.map((name) => (
                <Button key={name} variant="footer" asChild>
                  <a
                    href={profile + '/' + name.toLowerCase()}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {name}
                    <ArrowUpRight
                      aria-hidden
                      data-icon="inline-end"
                      className="opacity-50"
                    />
                  </a>
                </Button>
              ))}
            </div>
          </nav>
        </div>
        <Separator className="mt-6" />
        <div className="flex flex-wrap items-center justify-between gap-x-3 py-4 text-xs text-muted-foreground">
          <span>© {year} 帧取 Framefetch</span>
          <a
            href={profile}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 flex-wrap items-center gap-x-2 hover:text-foreground"
          >
            <span className="font-medium text-foreground">Stephen Qiu</span>
            @StephenQiu30
          </a>
        </div>
        <Wordmark />
      </div>
    </footer>
  );
}
