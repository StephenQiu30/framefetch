'use client';

import { CaretDownIcon } from '@phosphor-icons/react';
import Link from 'next/link';
import { adminDestinations } from '@/components/layout/admin-destinations';
import { PageNavigation } from '@/components/layout/page-navigation';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
} from '@/components/ui/navigation-menu';
import { useT } from '@/lib/i18n/i18n-provider';

export function AdminPageNavigation({
  current,
  fallbackHref,
}: {
  current: (typeof adminDestinations)[number]['href'];
  fallbackHref: string;
}) {
  const t = useT();
  return (
    <PageNavigation
      action={
        <>
          <NavigationMenu
            aria-label={t('chrome.admin')}
            className="hidden max-w-none xl:flex"
            viewport={false}
          >
            <NavigationMenuList className="gap-1">
              {adminDestinations.map(({ href, labelKey, icon: Icon }) => {
                const active = current === href;
                return (
                  <NavigationMenuItem key={href}>
                    <NavigationMenuLink
                      active={active}
                      asChild
                      className={buttonVariants({
                        size: 'sm',
                        variant: active ? 'secondary' : 'ghost',
                      })}
                    >
                      <Link
                        aria-current={active ? 'page' : undefined}
                        href={href}
                      >
                        <Icon aria-hidden />
                        {t(labelKey)}
                      </Link>
                    </NavigationMenuLink>
                  </NavigationMenuItem>
                );
              })}
            </NavigationMenuList>
          </NavigationMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button className="xl:hidden" size="sm" variant="outline">
                {t('chrome.admin')}
                <CaretDownIcon aria-hidden data-icon="inline-end" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuGroup>
                <DropdownMenuLabel>{t('chrome.admin')}</DropdownMenuLabel>
                {adminDestinations.map(({ href, labelKey, icon: Icon }) => (
                  <DropdownMenuItem asChild key={href}>
                    <Link
                      aria-current={current === href ? 'page' : undefined}
                      href={href}
                    >
                      <Icon aria-hidden />
                      {t(labelKey)}
                    </Link>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
      fallbackHref={fallbackHref}
    />
  );
}
