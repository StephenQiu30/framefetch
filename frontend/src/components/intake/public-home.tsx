'use client';

import Link from 'next/link';
import { useLocale, useT } from '@/lib/i18n/i18n-provider';
import { siteConfig } from '@/lib/site';
import { GuestWorkspace } from './guest-workspace';
import styles from './public-home.module.css';

export function PublicHome() {
  const en = useLocale() === 'en-US';
  const t = useT();
  return (
    <div data-home-view-root="public" className={styles.home}>
      <header className={styles.hero}>
        <h1>
          {en ? 'Download video.' : '下载视频，'}
          <br />
          {en ? 'Explore every shot.' : '逐镜头分析。'}
        </h1>
        <div className={styles.actions}>
          <Link href="/user/register">{en ? 'Get started' : '开始使用'}</Link>
          <a href={siteConfig.repositoryUrl}>{t('home.viewSource')}</a>
        </div>
      </header>
      <GuestWorkspace />
    </div>
  );
}
