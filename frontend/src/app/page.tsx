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
    <div className="overflow-clip">
      <header>
        <nav
          aria-label="主导航"
          className="mx-auto flex h-[76px] max-w-[1328px] items-center gap-4 px-10 max-sm:h-16 max-sm:gap-1 max-sm:px-5"
        >
          <Brand />
          <div className="ml-auto flex items-center gap-2 max-sm:gap-0">
            <Button variant="ghost" size="lg" asChild className="max-sm:hidden">
              <a href="#steps">下载流程</a>
            </Button>
            <DownloadGuide />
            <DisplayMenu />
          </div>
          <Separator
            orientation="vertical"
            className="max-sm:hidden data-vertical:h-5 data-vertical:self-center"
          />
          <Button size="pill" asChild className="max-sm:hidden">
            <Link prefetch={false} href="/workspace">
              进入工作台
            </Link>
          </Button>
        </nav>
        <Separator />
      </header>
      <main id="content" tabIndex={-1}>
        <section
          aria-labelledby="headline"
          className="relative mx-auto flex max-w-[1328px] flex-col px-10 max-sm:px-5"
        >
          <div className="relative z-10 w-fit pt-[clamp(80px,7.6vw,122px)] pb-[clamp(80px,7.6vw,122px)] max-md:pt-16 max-md:pb-4">
            <h1
              id="headline"
              className="text-[clamp(40px,4.2vw,64px)] leading-[1.23] font-semibold tracking-[-0.045em] max-md:text-[clamp(30px,8.8vw,46px)]"
            >
              粘贴一条链接，
              <br />
              把视频保存到本地。
            </h1>
            <div className="mt-10 flex flex-wrap items-center gap-3 max-md:mt-7 max-sm:gap-2">
              <Button size="hero" asChild>
                <Link prefetch={false} href="/workspace">
                  进入工作台
                  <ArrowRight data-icon="inline-end" />
                </Link>
              </Button>
              <Button size="hero" variant="secondary" asChild>
                <a href="#steps">查看流程</a>
              </Button>
            </div>
          </div>
          <div className="pointer-events-none absolute -right-[7%] top-0 h-full w-[64%] md:max-lg:-right-[3%] md:max-lg:w-[58%] max-md:relative max-md:right-0 max-md:-mx-5 max-md:h-auto max-md:w-auto max-md:aspect-[2.05] sm:max-md:-mx-10">
            <Viewfinder />
          </div>
        </section>
        <section
          aria-labelledby="preview"
          className="mx-auto max-w-[1328px] px-6 max-sm:px-5"
        >
          <h2
            id="preview"
            className="mb-9 flex items-center justify-end gap-2 px-4 text-[13px] text-muted-foreground max-sm:mt-5 max-sm:mb-9 max-sm:justify-start max-sm:px-0"
          >
            工作台预览
            <ArrowDown className="size-4" aria-hidden="true" />
          </h2>
          <WorkspacePreview />
        </section>
        <section
          aria-labelledby="steps"
          className="mx-auto max-w-[1328px] px-10 pt-24 pb-28 max-sm:px-5 max-sm:py-16"
        >
          <h2
            id="steps"
            tabIndex={-1}
            className="mb-9 scroll-mt-8 text-[34px] font-semibold tracking-tight max-sm:mb-6 max-sm:text-2xl"
          >
            下载流程
          </h2>
          <Separator />
          <ol className="mt-11 grid gap-9 max-sm:mt-7 md:grid-cols-3">
            {downloadSteps.map(({ Icon, title, text }) => (
              <li key={title}>
                <h3 className="flex items-center gap-3 text-xl font-medium max-sm:text-lg">
                  <Icon
                    className="size-5 text-muted-foreground"
                    aria-hidden="true"
                  />
                  {title}
                </h3>
                <p className="mt-3 leading-relaxed text-muted-foreground max-sm:mt-1.5 max-sm:text-sm">
                  {text}
                </p>
              </li>
            ))}
          </ol>
        </section>
      </main>
      <footer className="mx-auto max-w-[1328px] px-10 max-sm:px-5">
        <Separator />
        <div className="flex flex-wrap items-center justify-between gap-3 py-9">
          <Brand />
          <span className="text-sm text-muted-foreground">
            帧取 · 个人自托管
          </span>
        </div>
      </footer>
    </div>
  );
}
