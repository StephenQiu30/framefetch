'use client';

import { SignOutIcon, UserCircleIcon } from '@phosphor-icons/react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { adminDestinations } from '@/components/layout/admin-destinations';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { avatarUrl } from '@/lib/avatar';
import { useT } from '@/lib/i18n/i18n-provider';

type HeaderAccountProps = {
  loading: boolean;
  onSignOut: () => void;
  pathname: string;
  signingOut: boolean;
  user?: API.UserResponse;
};

export function HeaderAccount({
  loading,
  onSignOut,
  pathname,
  signingOut,
  user,
}: HeaderAccountProps) {
  const t = useT();
  const [menuOpen, setMenuOpen] = useState(false);
  const openedByHover = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  function cancelHoverClose() {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }

  function scheduleHoverClose() {
    if (!openedByHover.current) return;
    cancelHoverClose();
    closeTimer.current = setTimeout(() => {
      setMenuOpen(false);
      closeTimer.current = null;
    }, 180);
  }

  return (
    <div
      className="flex shrink-0 items-center justify-end"
      data-slot="header-account"
    >
      {loading ? (
        <Skeleton aria-hidden className="h-9 w-20" />
      ) : user ? (
        <DropdownMenu
          modal={false}
          onOpenChange={(open) => {
            cancelHoverClose();
            if (!open) openedByHover.current = false;
            setMenuOpen(open);
          }}
          open={menuOpen}
        >
          <DropdownMenuTrigger asChild>
            <Button
              aria-label={t('chrome.openAccountMenu')}
              onKeyDown={() => {
                cancelHoverClose();
                openedByHover.current = false;
              }}
              onPointerEnter={(event) => {
                if (event.pointerType !== 'mouse') return;
                cancelHoverClose();
                if (!menuOpen) {
                  openedByHover.current = true;
                  setMenuOpen(true);
                }
              }}
              onPointerLeave={scheduleHoverClose}
              size="icon-lg"
              variant="ghost"
            >
              <Avatar>
                <AvatarImage alt="" src={avatarUrl(user)} />
                <AvatarFallback>
                  {user.username.slice(0, 1).toUpperCase()}
                </AvatarFallback>
              </Avatar>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            aria-label={t('chrome.accountMenuLabel')}
            className="w-60"
            onCloseAutoFocus={(event) => {
              if (openedByHover.current) {
                event.preventDefault();
                openedByHover.current = false;
              }
            }}
            onPointerEnter={cancelHoverClose}
            onPointerLeave={scheduleHoverClose}
          >
            <DropdownMenuLabel>
              <span className="block truncate font-medium text-foreground">
                {user.username}
              </span>
              <span className="mt-0.5 block truncate normal-case">
                {user.email}
              </span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem asChild>
                <Link
                  aria-current={
                    pathname.startsWith('/account') ? 'page' : undefined
                  }
                  href="/account"
                >
                  <UserCircleIcon aria-hidden />
                  {t('chrome.account')}
                </Link>
              </DropdownMenuItem>
            </DropdownMenuGroup>
            {user.role === 'admin' ? (
              <DropdownMenuGroup>
                <DropdownMenuLabel>{t('chrome.admin')}</DropdownMenuLabel>
                {adminDestinations.map(({ href, icon: Icon, labelKey }) => (
                  <DropdownMenuItem asChild key={href}>
                    <Link
                      aria-current={
                        pathname.startsWith(href) ? 'page' : undefined
                      }
                      href={href}
                    >
                      <Icon aria-hidden />
                      {t(labelKey)}
                    </Link>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem disabled={signingOut} onSelect={onSignOut}>
                <SignOutIcon aria-hidden />
                {signingOut ? t('chrome.signingOut') : t('chrome.signOut')}
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <Button asChild className="w-full" size="lg" variant="ghost">
          <Link href={`/user/login?redirect=${encodeURIComponent(pathname)}`}>
            <UserCircleIcon aria-hidden />
            <span>{t('chrome.accountMenu')}</span>
          </Link>
        </Button>
      )}
    </div>
  );
}
