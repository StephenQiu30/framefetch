'use client';

import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { cn } from 'cn';
import Image from 'next/image';
import Link from 'next/link';
import { useAuth } from '@/components/auth/auth-provider';
import { SurfaceLight } from '@/components/layout/surface-light';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/i18n-provider';
import { siteConfig } from '@/lib/site';
import styles from './site-footer.module.css';

const projects = ['CVory', 'Ripplesight', 'Glowloom'] as const;
const column =
  'flex flex-col items-start text-sm [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_a]:gap-1 [&_a]:text-muted-foreground [&_a:hover]:text-foreground md:[&_a]:min-h-9 [&_h2]:mb-2 [&_h2]:font-medium';

export default function SiteFooter({ className }: { className?: string }) {
  const t = useT();
  const { user } = useAuth();
  if (user)
    return (
      <footer
        id="site-footer"
        data-slot="footer"
        className={cn('mt-6 shrink-0 border-t', className)}
      >
        <div className="content-shell flex flex-wrap items-center justify-between gap-3 py-5">
          <Button asChild variant="ghost">
            <Link href="/">
              <Image alt="" src="/logo.svg" width={20} height={20} />
              {t('chrome.footerBrand')}
            </Link>
          </Button>
          <nav
            aria-label={t('chrome.footerHelp')}
            className="flex flex-wrap items-center gap-1"
          >
            <Button asChild variant="ghost" size="sm">
              <Link href="/guide/">{t('chrome.guide')}</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <a href={siteConfig.documentationUrl}>{t('chrome.docs')}</a>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <a href={siteConfig.repositoryUrl}>
                GitHub
                <ArrowUpRightIcon aria-hidden data-icon="inline-end" />
              </a>
            </Button>
          </nav>
        </div>
      </footer>
    );
  const { maintainer, repositoryUrl, licenseUrl, documentationUrl } =
    siteConfig;
  return (
    <footer
      id="site-footer"
      data-slot="footer"
      className={cn('mt-12 shrink-0 border-t', className)}
    >
      <div className="content-shell pt-12 sm:pt-20">
        <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-[2fr_1fr_1fr_1fr]">
          <div className="col-span-full md:col-span-1">
            <Link
              href="/"
              className="focus-ring inline-flex items-center gap-2 text-lg font-semibold tracking-tight"
            >
              <Image alt="" src="/logo.svg" width={32} height={32} />
              {t('chrome.footerBrand')}
            </Link>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              {t('chrome.authorizedOnly')}
            </p>
          </div>
          <nav aria-labelledby="footer-help" className={column}>
            <h2 id="footer-help">{t('chrome.footerHelp')}</h2>
            <Link href="/guide/">{t('chrome.guide')}</Link>
            <Link href="/self-hosting/">{t('chrome.selfHosting')}</Link>
            <Link href="/about/">{t('chrome.about')}</Link>
            <a href={documentationUrl}>{t('chrome.docs')}</a>
          </nav>
          <nav aria-labelledby="footer-community" className={column}>
            <h2 id="footer-community">{t('chrome.community')}</h2>
            <a href={repositoryUrl}>GitHub</a>
            <a href={`${repositoryUrl}/issues`}>{t('chrome.issues')}</a>
            <a href={licenseUrl}>{t('chrome.license')}</a>
          </nav>
          <nav
            aria-labelledby="footer-projects"
            className={cn(column, 'col-span-full md:col-span-1')}
          >
            <h2 id="footer-projects">{t('chrome.projectLinks')}</h2>
            <div className="flex w-full flex-wrap justify-between gap-x-3 md:flex-col">
              {projects.map((name) => (
                <a
                  key={name}
                  href={`${maintainer.url}/${name.toLowerCase()}`}
                  className="group w-fit"
                >
                  {name}
                  <ArrowUpRightIcon
                    aria-hidden
                    className="size-3.5 opacity-50 group-hover:opacity-100"
                  />
                </a>
              ))}
            </div>
          </nav>
        </div>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-x-3 border-t py-4 text-xs text-muted-foreground">
          <span>
            © {new Date().getFullYear()} {t('chrome.footerBrand')}
          </span>
          <a
            className="inline-flex min-h-11 flex-wrap items-center gap-x-2 hover:text-foreground"
            href={maintainer.url}
          >
            <span className="font-medium text-foreground">Stephen Qiu</span> @
            {maintainer.name}
          </a>
        </div>
        <div aria-hidden="true" className={cn(styles.wordmark, 'print:hidden')}>
          <div className={styles.light}>
            <SurfaceLight wordmark />
          </div>
        </div>
      </div>
    </footer>
  );
}
