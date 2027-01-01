import Link from 'next/link';
import { ArrowDown, ArrowRight } from 'lucide-react';
import { BasicLayout } from '@/components/layout/basic-layout';
import { downloadSteps } from '@/components/download-guide';
import { Button } from '@/components/ui/button';
import { Viewfinder } from '@/features/landing/viewfinder';
import { WorkspacePreview } from '@/features/landing/preview';

export default function Home() {
  return (
    <BasicLayout
      navigation={
        <Button variant="ghost" size="lg" asChild className="max-sm:hidden">
          <a href="#steps">下载流程</a>
        </Button>
      }
      action={
        <Button asChild size="lg" className="max-sm:hidden">
          <Link prefetch={false} href="/workspace">
            进入工作台
          </Link>
        </Button>
      }
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_65%_55%_at_50%_-15%,rgba(0,0,0,0.045),transparent)] dark:bg-[radial-gradient(ellipse_65%_55%_at_50%_-15%,rgba(255,255,255,0.075),transparent)]"
      />

      <section aria-labelledby="headline" className="relative flex flex-col">
        <div className="relative z-10 max-w-[680px] pt-[clamp(56px,6vw,92px)] pb-[clamp(48px,5vw,80px)] max-md:pt-14 max-md:pb-4">
          <h1
            id="headline"
            className="text-[clamp(38px,4.1vw,62px)] leading-[1.16] font-semibold tracking-[-0.045em] text-balance max-md:text-[clamp(30px,8.5vw,44px)]"
          >
            粘贴一条链接，
            <br />
            把视频保存到本地。
          </h1>
          <p className="mt-5 max-w-[500px] text-base leading-relaxed text-muted-foreground max-sm:mt-4 max-sm:text-sm">
            保存公开视频为 MP4。凭任务编号查看进度，取回文件。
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

      <section aria-labelledby="preview">
        <h2
          id="preview"
          className="mb-6 flex items-center justify-end gap-2 px-2 text-xs font-medium tracking-wide text-muted-foreground max-sm:mt-4 max-sm:mb-5 max-sm:justify-start max-sm:px-0"
        >
          工作台预览
          <ArrowDown className="size-3.5" aria-hidden="true" />
        </h2>
        <WorkspacePreview />
      </section>

      <section aria-labelledby="steps" className="py-24 max-sm:py-16">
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
    </BasicLayout>
  );
}
