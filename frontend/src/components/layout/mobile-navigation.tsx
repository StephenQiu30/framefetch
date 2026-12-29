'use client';

import { ListIcon, SignOutIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import { MobileNavigationItems } from '@/components/layout/mobile-navigation-items';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { NavigationMenu } from '@/components/ui/navigation-menu';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { avatarUrl } from '@/lib/avatar';
import { useT } from '@/lib/i18n/i18n-provider';

type MobileNavigationProps = {
  loading: boolean;
  onSignOut: () => Promise<void>;
  pathname: string;
  signingOut: boolean;
  user?: API.UserResponse;
};

export function MobileNavigation({
  loading,
  onSignOut,
  pathname,
  signingOut,
  user,
}: MobileNavigationProps) {
  const t = useT();
  const navigationTitleRef = useRef<HTMLHeadingElement>(null);

  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open || !window.matchMedia) return;
    const breakpoint = getComputedStyle(document.documentElement)
      .getPropertyValue('--breakpoint-lg')
      .trim();
    if (!breakpoint) return;
    const desktop = window.matchMedia(`(min-width: ${breakpoint})`);
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setOpen(false);
    };
    desktop.addEventListener('change', onChange);
    return () => desktop.removeEventListener('change', onChange);
  }, [open]);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          aria-label={t('chrome.openNavigation')}
          className="lg:hidden"
          disabled={loading}
          size="icon-lg"
          variant="ghost"
        >
          <ListIcon aria-hidden />
        </Button>
      </SheetTrigger>
      <SheetContent
        className="max-h-dvh overflow-hidden data-[side=top]:border-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          navigationTitleRef.current?.focus();
        }}
        side="top"
      >
        <SheetHeader className="shrink-0">
          <SheetTitle ref={navigationTitleRef} tabIndex={-1}>
            {t('chrome.navigation')}
          </SheetTitle>
          <SheetDescription className="sr-only">
            {t('chrome.navigationDescription')}
          </SheetDescription>
        </SheetHeader>
        {user ? (
          <div className="flex shrink-0 items-center gap-3 px-4">
            <Avatar size="lg">
              <AvatarImage alt="" src={avatarUrl(user)} />
              <AvatarFallback>
                {user.username.slice(0, 1).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="truncate font-medium">{user.username}</p>
              <p className="truncate text-xs text-muted-foreground">
                {user.email}
              </p>
            </div>
          </div>
        ) : null}
        <NavigationMenu
          aria-label={t('chrome.mobileNav')}
          className="block min-h-0 max-w-none flex-1 overflow-y-auto overscroll-contain"
          orientation="vertical"
          viewport={false}
        >
          <MobileNavigationItems pathname={pathname} user={user} />
        </NavigationMenu>
        {user ? (
          <SheetFooter className="shrink-0">
            <SheetClose asChild>
              <Button
                className="w-full justify-start"
                disabled={signingOut}
                onClick={() => void onSignOut()}
                variant="ghost"
              >
                {signingOut ? (
                  <Spinner aria-hidden data-icon="inline-start" />
                ) : (
                  <SignOutIcon aria-hidden data-icon="inline-start" />
                )}
                {signingOut ? t('chrome.signingOut') : t('chrome.signOut')}
              </Button>
            </SheetClose>
          </SheetFooter>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
