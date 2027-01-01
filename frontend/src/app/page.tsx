import Link from 'next/link';
import { ArrowDown, ArrowRight } from 'lucide-react';
import { Brand } from '@/components/brand';
import { DisplayMenu } from '@/components/display-menu';
import { DownloadGuide, downloadSteps } from '@/components/download-guide';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Viewfinder } from '@/features/landing/viewfinder';
import { WorkspacePreview } from '@/features/landing/preview';

export default function Home() {
  return (
    <div className="min-h-svh overflow-x-clip bg-background">
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/80 backdrop-blur-md">
        <nav
          aria-label="主导航"
          className="mx-auto flex h-[60px] max-w-[1280px] items-center gap-3 px-8 max-sm:h-14 max-sm:gap-1 max-sm:px-4"
        >
          <Brand />
          <div className="ml-auto flex items-center gap-1 max-sm:gap-0">
            <Button variant="ghost" size="lg" asChild className="max-sm:hidden">
              <a href="#steps">下载流程</a>
            </Button>
            <DownloadGuide />
            <DisplayMenu />
          </div>
          <Separator
            orientation="vertical"
            className="max-sm:hidden data-vertical:h-4 data-vertical:self-center"
          />
          <Button
            size="pill"
            asChild
            className="transition-transform duration-150 ease-[var(--ease-out-expo)] active:scale-[0.97] max-sm:hidden"
          >
            <Link prefetch={false} href="/workspace">
              进入工作台
            </Link>
          </Button>
        </nav>
      </header>

      <main id="content" tabIndex={-1} className="relative">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_65%_55%_at_50%_-15%,rgba(0,0,0,0.045),transparent)] dark:bg-[radial-gradient(ellipse_65%_55%_at_50%_-15%,rgba(255,255,255,0.075),transparent)]"
        />

        <section
          aria-labelledby="headline"
          className="relative mx-auto flex max-w-[1280px] flex-col px-8 max-sm:px-4"
        >
          <div className="relative z-10 max-w-[680px] pt-[clamp(72px,7.2vw,116px)] pb-[clamp(64px,6.5vw,104px)] max-md:pt-14 max-md:pb-4">
            <h1
              id="headline"
              className="text-[clamp(38px,4.1vw,62px)] leading-[1.16] font-semibold tracking-[-0.045em] text-balance max-md:text-[clamp(30px,8.5vw,44px)]"
            >
              粘贴一条链接，
              <br />
              把视频保存到本地。
            </h1>
            <p className="mt-5 max-w-[500px] text-base leading-relaxed text-muted-foreground max-sm:mt-4 max-sm:text-sm">
              克制、纯净的个人视频下载工作台。保留任务编号与校验摘要，随时取回完整
              MP4。
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3 max-md:mt-7 max-sm:gap-2">
              <Button
                size="hero"
                asChild
                className="transition-transform duration-150 ease-[var(--ease-out-expo)] active:scale-[0.97]"
              >
                <Link prefetch={false} href="/workspace">
                  进入工作台
                  <ArrowRight data-icon="inline-end" />
                </Link>
              </Button>
              <Button
                size="hero"
                variant="secondary"
                asChild
                className="transition-transform duration-150 ease-[var(--ease-out-expo)] active:scale-[0.97]"
              >
                <a href="#steps">查看流程</a>
              </Button>
            </div>
          </div>
          <div className="pointer-events-none absolute -right-[6%] top-0 h-full w-[60%] md:max-lg:-right-[2%] md:max-lg:w-[54%] max-md:relative max-md:right-0 max-md:-mx-4 max-md:h-auto max-md:w-auto max-md:aspect-[2.05] sm:max-md:-mx-8">
            <Viewfinder />
          </div>
        </section>

        <section
          aria-labelledby="preview"
          className="mx-auto max-w-[1280px] px-6 max-sm:px-4"
        >
          <h2
            id="preview"
            className="mb-6 flex items-center justify-end gap-2 px-2 text-xs font-medium tracking-wide text-muted-foreground max-sm:mt-4 max-sm:mb-5 max-sm:justify-start max-sm:px-0"
          >
            工作台预览
            <ArrowDown className="size-3.5" aria-hidden="true" />
          </h2>
          <WorkspacePreview />
        </section>

        <section
          aria-labelledby="steps"
          className="mx-auto max-w-[1280px] px-8 pt-24 pb-24 max-sm:px-4 max-sm:py-16"
        >
          <div className="mb-8 flex items-end justify-between gap-4 max-sm:mb-6">
            <h2
              id="steps"
              tabIndex={-1}
              className="scroll-mt-20 text-[30px] font-semibold tracking-[-0.03em] max-sm:text-2xl"
            >
              下载流程
            </h2>
            <span className="text-xs text-muted-foreground max-sm:hidden">
              公开单条链接 · MP4 本地交付
            </span>
          </div>
          <ol className="grid divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card md:grid-cols-3 md:divide-x md:divide-y-0">
            {downloadSteps.map(({ Icon, title, text }) => (
              <li key={title} className="flex flex-col gap-3 p-7 max-sm:p-5">
                <div className="flex items-center gap-2.5 text-base font-medium">
                  <Icon
                    className="size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <h3>{title}</h3>
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {text}
                </p>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="border-t border-border/80">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-8 py-7 max-sm:px-4 max-sm:py-6">
          <Brand />
          <span className="text-xs text-muted-foreground">
            帧取 · 个人自托管
          </span>
        </div>
      </footer>
    </div>
  );
}
