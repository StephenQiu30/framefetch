'use client';

import { CaretDownIcon } from '@phosphor-icons/react';
import Link from 'next/link';
import { adminDestinations } from '@/components/layout/admin-destinations';
import { PageNavigation } from '@/components/layout/page-navigation';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
      fallbackHref={fallbackHref}
      action={
        <>
          <ul
            aria-label={t('chrome.admin')}
            className="hidden items-center gap-1 lg:flex"
          >
            {adminDestinations.map(({ href, labelKey, icon: Icon }) => (
              <li key={href}>
                <Button
                  asChild
                  variant={current === href ? 'secondary' : 'ghost'}
                >
                  <Link
                    href={href}
                    aria-current={current === href ? 'page' : undefined}
                  >
                    <Icon aria-hidden data-icon="inline-start" />
                    {t(labelKey)}
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="lg:hidden">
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
                      href={href}
                      aria-current={current === href ? 'page' : undefined}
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
    />
  );
}
