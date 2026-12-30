'use client';

import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { cn } from 'cn';
import Image from 'next/image';
import Link from 'next/link';
import { useTheme } from 'next-themes';
import SpotlightCard from '@/components/react-bits/SpotlightCard';
import { Separator } from '@/components/ui/separator';
import { useT } from '@/lib/i18n/i18n-provider';
import { siteConfig } from '@/lib/site';

const projects = ['CVory', 'Ripplesight', 'Glowloom'] as const;

const footerLinkClass =
  'inline-flex min-h-9 items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground lg:min-h-7';

export default function SiteFooter({ className }: { className?: string }) {
  const t = useT();
  const { resolvedTheme } = useTheme();
  const spotlightTheme = resolvedTheme === 'light' ? 'light' : 'dark';
  const {
    maintainer,
    repositoryUrl,
    desktopRepositoryUrl,
    mobileRepositoryUrl,
    licenseUrl,
    documentationUrl,
  } = siteConfig;

  return (
    <footer
      className={cn(
        'mt-auto shrink-0 border-t border-border bg-surface/40',
        className,
      )}
      data-slot="footer"
      id="site-footer"
    >
      <div className="content-shell flex flex-col gap-10 py-12 lg:py-16">
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-[2fr_1fr_1fr_1fr_1fr]">
          <div className="col-span-full flex flex-col gap-3 md:col-span-1">
            <Link
              className="focus-ring inline-flex w-fit items-center gap-2.5 rounded-md text-base font-medium tracking-[-0.025em] text-foreground"
              href="/"
            >
              <Image alt="" height={28} src="/logo.svg" width={28} />
              {t('chrome.footerBrand')}
            </Link>
            <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
              {t('chrome.authorizedOnly')}
            </p>
          </div>

          <nav
            aria-labelledby="footer-help"
            className="flex flex-col items-start gap-1"
          >
            <h2
              className="mb-2 text-xs font-medium text-foreground"
              id="footer-help"
            >
              {t('chrome.footerHelp')}
            </h2>
            <Link className={footerLinkClass} href="/guide/">
              {t('chrome.guide')}
            </Link>
            <Link className={footerLinkClass} href="/self-hosting/">
              {t('chrome.selfHosting')}
            </Link>
            <Link className={footerLinkClass} href="/about/">
              {t('chrome.about')}
            </Link>
            <a className={footerLinkClass} href={documentationUrl}>
              {t('chrome.docs')}
            </a>
          </nav>

          <nav
            aria-labelledby="footer-clients"
            className="flex flex-col items-start gap-1"
          >
            <h2
              className="mb-2 text-xs font-medium text-foreground"
              id="footer-clients"
            >
              Clients
            </h2>
            <Link className={footerLinkClass} href="/">
              Web Workspace
            </Link>
            <a
              className={footerLinkClass}
              href={desktopRepositoryUrl}
              rel="noreferrer"
              target="_blank"
            >
              Electron Desktop
              <ArrowUpRightIcon aria-hidden className="size-3 opacity-60" />
            </a>
            <a
              className={footerLinkClass}
              href={mobileRepositoryUrl}
              rel="noreferrer"
              target="_blank"
            >
              Flutter Mobile
              <ArrowUpRightIcon aria-hidden className="size-3 opacity-60" />
            </a>
          </nav>

          <nav
            aria-labelledby="footer-community"
            className="flex flex-col items-start gap-1"
          >
            <h2
              className="mb-2 text-xs font-medium text-foreground"
              id="footer-community"
            >
              {t('chrome.community')}
            </h2>
            <a className={footerLinkClass} href={repositoryUrl}>
              GitHub
            </a>
            <a className={footerLinkClass} href={`${repositoryUrl}/issues`}>
              {t('chrome.issues')}
            </a>
            <a className={footerLinkClass} href={licenseUrl}>
              {t('chrome.license')}
            </a>
          </nav>

          <nav
            aria-labelledby="footer-projects"
            className="col-span-full flex flex-col items-start gap-1 md:col-span-1"
          >
            <h2
              className="mb-2 text-xs font-medium text-foreground"
              id="footer-projects"
            >
              {t('chrome.projectLinks')}
            </h2>
            <div className="flex w-full flex-wrap gap-x-5 md:flex-col md:gap-x-0">
              {projects.map((name) => (
                <a
                  className={cn(footerLinkClass, 'group w-fit')}
                  href={`${maintainer.url}/${name.toLowerCase()}`}
                  key={name}
                >
                  {name}
                  <ArrowUpRightIcon
                    aria-hidden
                    className="size-3 opacity-50 transition-opacity group-hover:opacity-100"
                  />
                </a>
              ))}
            </div>
          </nav>
        </div>

        <Separator />

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>
            © {new Date().getFullYear()} {t('chrome.footerBrand')}
          </span>
          <a
            className="inline-flex min-h-9 items-center gap-1.5 transition-colors hover:text-foreground"
            href={maintainer.url}
          >
            <span className="font-medium text-foreground">Stephen Qiu</span> @
            {maintainer.name}
          </a>
        </div>

        <div aria-hidden="true" className="overflow-hidden print:hidden">
          <SpotlightCard
            borderGlow={0.45}
            className="flex items-center justify-center overflow-hidden rounded-2xl p-6 sm:p-10"
            intensity={0.14}
            spotlightColor={spotlightTheme === 'dark' ? '#7170ff' : '#5e6ad2'}
            spotlightSize={320}
            style={{
              backgroundColor: 'var(--card)',
              boxShadow: 'none',
            }}
            theme={spotlightTheme}
          >
            <span className="max-w-full select-none truncate font-sans text-[clamp(1.75rem,8vw,6.25rem)] leading-none font-medium tracking-[-0.055em] text-foreground/[0.08]">
              FRAMEFETCH
            </span>
          </SpotlightCard>
        </div>
      </div>
    </footer>
  );
}
