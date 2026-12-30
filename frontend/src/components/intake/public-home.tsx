'use client';

import { ArrowDown, ArrowUpRight } from '@phosphor-icons/react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useLocale, useT } from '@/lib/i18n/i18n-provider';
import { siteConfig } from '@/lib/site';
import { GuestWorkspace } from './guest-workspace';

export function PublicHome() {
  const en = useLocale() === 'en-US';
  const t = useT();
  return (
    <div
      data-home-view-root="public"
      className="flex min-w-0 flex-col gap-14 pt-16 pb-12 sm:gap-20 sm:pt-24 lg:gap-24 lg:pt-40 lg:pb-24"
    >
      <header className="flex flex-col items-start gap-8 lg:gap-10">
        <h1 className="display-title">
          {en ? 'Download video.' : '下载视频，'}
          <br />
          {en ? 'Explore every shot.' : '逐镜头分析。'}
        </h1>
        <div className="flex w-full flex-wrap items-center gap-3">
          <Button asChild size="lg">
            <Link href="/user/register">{en ? 'Get started' : '开始使用'}</Link>
          </Button>
          <Button asChild size="lg" variant="secondary">
            <a href={siteConfig.repositoryUrl}>
              {t('home.viewSource')}
              <ArrowUpRight aria-hidden data-icon="inline-end" />
            </a>
          </Button>
          <Button
            asChild
            variant="outline"
            className="ml-auto hidden sm:inline-flex"
          >
            <a href="#preview">
              {t('chrome.workspace')}
              <ArrowDown aria-hidden data-icon="inline-end" />
            </a>
          </Button>
        </div>
      </header>
      <GuestWorkspace />
    </div>
  );
}
