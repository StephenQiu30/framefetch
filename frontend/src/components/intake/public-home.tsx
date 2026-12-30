'use client';

import { ArrowRightIcon, ArrowUpRightIcon } from '@phosphor-icons/react';
import Image from 'next/image';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useLocale, useT } from '@/lib/i18n/i18n-provider';
import { siteConfig } from '@/lib/site';
import { exampleUrl, GuestWorkspace } from './guest-workspace';

export function PublicHome() {
  const en = useLocale() === 'en-US';
  const t = useT();
  return (
    <div data-home-view-root="public" className="flex min-w-0 flex-col">
      <header className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-center pt-10 pb-9 sm:pt-16 sm:pb-14">
        <div>
          <h1 className="text-2xl leading-[1.3] font-semibold tracking-tight sm:text-[35px]">
            {en
              ? 'Bring video and scripts together.'
              : '把视频和剧本放在一起，'}
            <br />
            {en
              ? 'See how each shot tells the story.'
              : '逐镜看清故事如何展开。'}
          </h1>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button asChild>
              <Link href="/user/register">
                {en ? 'Get started' : '开始使用'}
                <ArrowUpRightIcon aria-hidden />
              </Link>
            </Button>
            <Button asChild variant="outline">
              <a href="#preview">{en ? 'Inspect a link' : '解析链接'}</a>
            </Button>
          </div>
        </div>
        <a
          href={exampleUrl}
          target="_blank"
          rel="noreferrer"
          className="focus-ring flex items-center gap-4 rounded-xl p-2 hover:bg-muted motion-safe:transition-colors"
        >
          <Image
            unoptimized
            src="/douyin-7674500434279406214.jpg"
            alt=""
            width={108}
            height={144}
            className="w-14 rounded-lg shadow-sm md:w-28"
          />
          <div className="space-y-2 pr-3 text-sm">
            <p className="font-medium">好像只能礼貌地问候😚</p>
            <p className="text-muted-foreground">辣椒酱 · 0:19</p>
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              v.douyin.com <ArrowUpRightIcon aria-hidden />
            </span>
          </div>
        </a>
      </header>
      <GuestWorkspace />
      <section className="flex flex-col items-start gap-8 py-16 lg:py-24">
        <h2 className="text-2xl font-medium tracking-tight sm:text-4xl">
          {en
            ? 'Run Framefetch on your own server.'
            : '在自己的服务器上运行帧取。'}
        </h2>
        <p className="max-w-2xl text-pretty leading-7 text-muted-foreground">
          {en
            ? 'Choose where to store your media and which model to use for analysis. Export reports as Markdown or DOCX.'
            : '自己选择素材存放的位置和分析使用的模型。完成后，导出 Markdown 或 DOCX 报告。'}
        </p>
        <div className="flex gap-3">
          <Button asChild className="rounded-full">
            <Link href="/self-hosting">{t('chrome.selfHosting')}</Link>
          </Button>
          <Button asChild variant="ghost" className="rounded-full">
            <a href={siteConfig.repositoryUrl}>
              {t('home.viewSource')}
              <ArrowRightIcon aria-hidden />
            </a>
          </Button>
        </div>
      </section>
    </div>
  );
}
