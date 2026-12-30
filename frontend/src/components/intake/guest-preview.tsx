'use client';
import {
  ClockCounterClockwise,
  Files,
  FilmSlate,
  Globe,
  Tray,
} from '@phosphor-icons/react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SurfaceLight } from '@/components/layout/surface-light';
import { Button } from '@/components/ui/button';
import { Item, ItemContent, ItemTitle } from '@/components/ui/item';
import { useT } from '@/lib/i18n/i18n-provider';

export function GuestPreview({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <Item
      variant="muted"
      className="relative isolate grid min-w-0 grid-cols-1 items-start lg:grid-cols-[14rem_minmax(0,1fr)]"
    >
      <SurfaceLight />
      <ItemContent className="relative flex flex-col gap-3">
        <ItemTitle className="hidden items-center gap-2 lg:flex">
          <FilmSlate aria-hidden />
          {t('chrome.workspace')}
        </ItemTitle>
        <nav
          className="grid grid-cols-2 gap-1 sm:grid-cols-4 lg:grid-cols-1"
          aria-label={t('chrome.workspace')}
        >
          {(
            [
              ['#preview', Tray, t('chrome.home')],
              ['/history', ClockCounterClockwise, t('chrome.history')],
              ['/documents', Files, t('chrome.documents')],
              ['/providers', Globe, t('chrome.providers')],
            ] as const
          ).map(([href, Icon, label], index) => (
            <Button
              asChild
              key={href}
              variant={index === 0 ? 'secondary' : 'ghost'}
              className="justify-start"
            >
              <Link
                href={href}
                prefetch={false}
                aria-current={index === 0 ? 'location' : undefined}
              >
                <Icon aria-hidden data-icon="inline-start" />
                {label}
              </Link>
            </Button>
          ))}
        </nav>
      </ItemContent>
      <Item variant="default" className="relative min-w-0">
        <ItemContent className="min-w-0 gap-8 sm:py-6 lg:px-8">
          {children}
        </ItemContent>
      </Item>
    </Item>
  );
}
