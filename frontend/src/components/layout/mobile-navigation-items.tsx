'use client';
import {
  BookOpenIcon,
  ClockCounterClockwiseIcon,
  DesktopTowerIcon,
  FileTextIcon,
  GithubLogoIcon,
  HouseIcon,
  InfoIcon,
  ListBulletsIcon,
  PulseIcon,
  StackIcon,
  UserCircleIcon,
  UserPlusIcon,
} from '@phosphor-icons/react';
import { type ReactNode, useId } from 'react';
import { adminDestinations } from '@/components/layout/admin-destinations';

import { MobileNavigationLink as MobileLink } from '@/components/layout/mobile-navigation-link';
import { NavigationMenuList } from '@/components/ui/navigation-menu';
import { useT } from '@/lib/i18n/i18n-provider';
import { isPublicPage, siteConfig } from '@/lib/site';

export function MobileNavigationItems({
  pathname,
  user,
}: {
  pathname: string;
  user?: API.UserResponse;
}) {
  const t = useT();
  return (
    <div className="grid gap-6 px-4 pb-4">
      <MobileNavigationSection title={t('chrome.workspace')}>
        <MobileLink active={pathname === '/'} href="/">
          <HouseIcon aria-hidden />
          {t('chrome.home')}
        </MobileLink>
        {!user && isPublicPage(pathname) ? (
          <>
            <MobileLink href="/#preview">
              <DesktopTowerIcon aria-hidden />
              {t('chrome.preview')}
            </MobileLink>
            <MobileLink href="/guide#capabilities">
              <StackIcon aria-hidden />
              {t('chrome.productCapabilities')}
            </MobileLink>
            <MobileLink href="/self-hosting">
              <DesktopTowerIcon aria-hidden />
              {t('chrome.selfHostedArchitecture')}
            </MobileLink>
          </>
        ) : (
          <>
            <MobileLink
              active={pathname === '/history' || pathname === '/history/'}
              href="/history"
            >
              <ClockCounterClockwiseIcon aria-hidden />
              {t('chrome.history')}
            </MobileLink>
            <MobileLink
              active={pathname.startsWith('/documents')}
              href="/documents"
            >
              <FileTextIcon aria-hidden />
              {t('chrome.documents')}
            </MobileLink>
            <MobileLink
              active={pathname.startsWith('/providers')}
              href="/providers"
            >
              <PulseIcon aria-hidden />
              {t('chrome.providers')}
            </MobileLink>
          </>
        )}
        {user ? (
          <>
            <MobileLink
              active={pathname.startsWith('/history/activity')}
              href="/history/activity"
            >
              <ListBulletsIcon aria-hidden />
              {t('chrome.activity')}
            </MobileLink>
            <MobileLink
              active={pathname.startsWith('/account')}
              href="/account"
            >
              <UserCircleIcon aria-hidden />
              {t('chrome.account')}
            </MobileLink>
          </>
        ) : (
          <>
            <MobileLink
              href={`/user/login?redirect=${encodeURIComponent(pathname)}`}
            >
              <UserCircleIcon aria-hidden />
              {t('chrome.loginAccount')}
            </MobileLink>
            <MobileLink href="/user/register">
              <UserPlusIcon aria-hidden />
              {t('chrome.registerAccount')}
            </MobileLink>
          </>
        )}
      </MobileNavigationSection>
      {user?.role === 'admin' ? (
        <MobileNavigationSection title={t('chrome.admin')}>
          {adminDestinations.map(({ href, icon: Icon, labelKey }) => (
            <MobileLink
              key={href}
              active={pathname.startsWith(href)}
              href={href}
            >
              <Icon aria-hidden />
              {t(labelKey)}
            </MobileLink>
          ))}
        </MobileNavigationSection>
      ) : null}
      <MobileNavigationSection title={t('chrome.resources')}>
        <MobileLink active={pathname.startsWith('/guide')} href="/guide/">
          <BookOpenIcon aria-hidden />
          {t('chrome.guide')}
        </MobileLink>
        <MobileLink
          active={pathname.startsWith('/self-hosting')}
          href="/self-hosting"
        >
          <DesktopTowerIcon aria-hidden />
          {t('chrome.selfHosting')}
        </MobileLink>
        <MobileLink active={pathname.startsWith('/about')} href="/about/">
          <InfoIcon aria-hidden />
          {t('chrome.about')}
        </MobileLink>
        <MobileLink href={siteConfig.repositoryUrl}>
          <GithubLogoIcon aria-hidden />
          GitHub
        </MobileLink>
        <MobileLink href={siteConfig.documentationUrl}>
          <FileTextIcon aria-hidden />
          {t('chrome.docs')}
        </MobileLink>
      </MobileNavigationSection>
    </div>
  );
}

function MobileNavigationSection({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  const titleId = useId();

  return (
    <section aria-labelledby={titleId} className="grid gap-2">
      <h3 className="text-xs font-medium text-muted-foreground" id={titleId}>
        {title}
      </h3>
      <NavigationMenuList className="grid w-full flex-none justify-stretch gap-1">
        {children}
      </NavigationMenuList>
    </section>
  );
}
