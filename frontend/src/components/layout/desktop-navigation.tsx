import {
  ArrowUpRightIcon,
  BookOpenIcon,
  CaretDownIcon,
  DesktopTowerIcon,
  GithubLogoIcon,
  InfoIcon,
} from '@phosphor-icons/react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useActiveSection } from '@/components/layout/section-navigation';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
} from '@/components/ui/navigation-menu';
import { useT } from '@/lib/i18n/i18n-provider';
import { siteConfig } from '@/lib/site';

const resources = [
  { href: '/guide', label: 'chrome.guide', Icon: BookOpenIcon },
  {
    href: '/self-hosting',
    label: 'chrome.selfHosting',
    Icon: DesktopTowerIcon,
  },
  { href: '/about', label: 'chrome.about', Icon: InfoIcon },
] as const;

const homeSections = ['preview', 'capabilities', 'architecture'];

export function DesktopNavigation({
  pathname,
  publicView,
}: {
  pathname: string;
  publicView: boolean;
}) {
  const t = useT();
  const path = pathname.replace(/\/$/, '') || '/';
  const section = useActiveSection(homeSections, publicView && path === '/');
  const inResources = resources.some((item) => item.href === path);
  return (
    <NavigationMenu
      aria-label={t('chrome.primaryNav')}
      className="hidden max-w-none flex-none lg:flex"
      viewport={false}
    >
      <NavigationMenuList className="gap-1">
        {publicView ? (
          <>
            <NavigationLink active={section === 'preview'} href="/#preview">
              {t('chrome.preview')}
            </NavigationLink>
            <NavigationLink
              active={section === 'capabilities'}
              href="/#capabilities"
            >
              {t('chrome.productCapabilities')}
            </NavigationLink>
            <NavigationLink
              active={section === 'architecture'}
              href="/#architecture"
            >
              {t('chrome.selfHostedArchitecture')}
            </NavigationLink>
            <NavigationLink href={siteConfig.repositoryUrl}>
              <GithubLogoIcon aria-hidden />
              <span className="max-xl:sr-only">GitHub</span>
              <ArrowUpRightIcon aria-hidden className="max-xl:hidden" />
            </NavigationLink>
          </>
        ) : (
          <>
            <NavigationLink active={path === '/'} href="/">
              {t('chrome.home')}
            </NavigationLink>
            <NavigationLink active={path === '/history'} href="/history">
              {t('chrome.history')}
            </NavigationLink>
            <NavigationLink
              active={path.startsWith('/documents')}
              href="/documents"
            >
              {t('chrome.documents')}
            </NavigationLink>
            <NavigationLink active={path === '/providers'} href="/providers">
              {t('chrome.providers')}
            </NavigationLink>
          </>
        )}
        <NavigationMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant={inResources ? 'secondary' : 'ghost'}
                aria-current={inResources ? 'location' : undefined}
              >
                {t('chrome.resources')}
                <CaretDownIcon aria-hidden data-icon="inline-end" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuGroup>
                {resources.map(({ href, label, Icon }) => (
                  <DropdownMenuItem asChild key={href}>
                    <Link
                      href={href}
                      aria-current={path === href ? 'page' : undefined}
                    >
                      <Icon aria-hidden />
                      {t(label)}
                    </Link>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </NavigationMenuItem>
      </NavigationMenuList>
    </NavigationMenu>
  );
}

function NavigationLink({
  active = false,
  children,
  href,
}: {
  active?: boolean;
  children: ReactNode;
  href: string;
}) {
  const external = href.startsWith('https://');

  return (
    <NavigationMenuItem>
      <NavigationMenuLink
        active={active}
        asChild
        className={buttonVariants({ variant: active ? 'secondary' : 'ghost' })}
      >
        <Link
          aria-current={
            active ? (href.includes('#') ? 'location' : 'page') : undefined
          }
          href={href}
          rel={external ? 'noreferrer' : undefined}
          target={external ? '_blank' : undefined}
        >
          {children}
        </Link>
      </NavigationMenuLink>
    </NavigationMenuItem>
  );
}
