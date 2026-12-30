'use client';

import {
  ArrowUpRightIcon,
  BookOpenIcon,
  CaretUpDownIcon,
  ClockCounterClockwiseIcon,
  DesktopTowerIcon,
  FileTextIcon,
  GithubLogoIcon,
  HouseIcon,
  InfoIcon,
  ListBulletsIcon,
  SignOutIcon,
  UserCircleIcon,
} from '@phosphor-icons/react';
import Image from 'next/image';
import Link from 'next/link';
import { adminDestinations } from '@/components/layout/admin-destinations';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarSeparator,
} from '@/components/ui/sidebar';
import { Spinner } from '@/components/ui/spinner';
import { avatarUrl } from '@/lib/avatar';
import { useT } from '@/lib/i18n/i18n-provider';
import { siteConfig } from '@/lib/site';

type AppSidebarProps = {
  onSignOut: () => void;
  pathname: string;
  signingOut: boolean;
  user: API.UserResponse;
};

const workspaceItems = [
  { href: '/', labelKey: 'chrome.home', icon: HouseIcon, exact: true },
  {
    href: '/history',
    labelKey: 'chrome.history',
    icon: ClockCounterClockwiseIcon,
    exact: true,
  },
  {
    href: '/history/activity',
    labelKey: 'chrome.activity',
    icon: ListBulletsIcon,
    exact: true,
  },
  {
    href: '/documents',
    labelKey: 'chrome.documents',
    icon: FileTextIcon,
    exact: false,
  },
] as const;

const resourceItems = [
  { href: '/guide', labelKey: 'chrome.guide', icon: BookOpenIcon },
  {
    href: '/self-hosting',
    labelKey: 'chrome.selfHosting',
    icon: DesktopTowerIcon,
  },
  { href: '/about', labelKey: 'chrome.about', icon: InfoIcon },
] as const;

function isActiveRoute(pathname: string, href: string, exact = false) {
  const current = pathname.replace(/\/$/, '') || '/';
  const target = href.replace(/\/$/, '') || '/';
  if (exact || target === '/') return current === target;
  return current === target || current.startsWith(`${target}/`);
}

export function AppSidebar({
  onSignOut,
  pathname,
  signingOut,
  user,
}: AppSidebarProps) {
  const t = useT();
  const isAdmin = user.role === 'admin';

  return (
    <Sidebar collapsible="icon" variant="sidebar">
      <SidebarHeader className="border-b border-sidebar-border px-2.5 py-2.5">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild size="lg" tooltip={t('chrome.brand')}>
              <Link aria-label={t('chrome.homeLabel')} href="/">
                <Image
                  alt=""
                  aria-hidden
                  className="size-6 shrink-0 rounded-md"
                  height={24}
                  loading="eager"
                  src="/logo.svg"
                  width={24}
                />
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="truncate text-sm font-medium tracking-[-0.02em] text-sidebar-foreground">
                    {t('chrome.brand')}
                  </span>
                  {isAdmin ? (
                    <Badge
                      variant="brand"
                      className="ml-auto h-4 px-1.5 text-[10px]"
                    >
                      Admin
                    </Badge>
                  ) : null}
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>{t('chrome.workspace')}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {workspaceItems.map(({ href, labelKey, icon: Icon, exact }) => {
                const active = isActiveRoute(pathname, href, exact);
                const label = t(labelKey);
                return (
                  <SidebarMenuItem key={href}>
                    <SidebarMenuButton
                      asChild
                      isActive={active}
                      tooltip={label}
                    >
                      <Link
                        aria-current={active ? 'page' : undefined}
                        href={href}
                      >
                        <Icon aria-hidden />
                        <span>{label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {isAdmin ? (
          <>
            <SidebarSeparator />
            <SidebarGroup>
              <SidebarGroupLabel>{t('chrome.admin')}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {adminDestinations.map(({ href, labelKey, icon: Icon }) => {
                    const active = isActiveRoute(pathname, href, false);
                    const label = t(labelKey);
                    return (
                      <SidebarMenuItem key={href}>
                        <SidebarMenuButton
                          asChild
                          isActive={active}
                          tooltip={label}
                        >
                          <Link
                            aria-current={active ? 'page' : undefined}
                            href={href}
                          >
                            <Icon aria-hidden />
                            <span>{label}</span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>

            <SidebarSeparator />
            <SidebarGroup>
              <SidebarGroupLabel>{t('chrome.resources')}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {resourceItems.map(({ href, labelKey, icon: Icon }) => {
                    const active = isActiveRoute(pathname, href, true);
                    const label = t(labelKey);
                    return (
                      <SidebarMenuItem key={href}>
                        <SidebarMenuButton
                          asChild
                          isActive={active}
                          tooltip={label}
                        >
                          <Link
                            aria-current={active ? 'page' : undefined}
                            href={href}
                          >
                            <Icon aria-hidden />
                            <span>{label}</span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                  <SidebarMenuItem>
                    <SidebarMenuButton asChild tooltip="GitHub">
                      <a
                        href={siteConfig.repositoryUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        <GithubLogoIcon aria-hidden />
                        <span className="flex-1 truncate">GitHub</span>
                        <ArrowUpRightIcon
                          aria-hidden
                          className="ml-auto opacity-50"
                        />
                      </a>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </>
        ) : null}
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border p-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  aria-label={t('chrome.openAccountMenu')}
                  className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                  size="lg"
                >
                  <Avatar className="size-7 rounded-md">
                    <AvatarImage alt="" src={avatarUrl(user)} />
                    <AvatarFallback className="rounded-md text-xs">
                      {user.username.slice(0, 1).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="grid flex-1 text-left text-xs leading-tight">
                    <span className="truncate font-medium text-sidebar-foreground">
                      {user.username}
                    </span>
                    <span className="truncate text-muted-foreground">
                      {user.email}
                    </span>
                  </div>
                  <CaretUpDownIcon
                    aria-hidden
                    className="ml-auto size-3.5 text-muted-foreground"
                  />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                aria-label={t('chrome.accountMenuLabel')}
                className="w-60"
                side="top"
                sideOffset={8}
              >
                <DropdownMenuLabel>
                  <span className="block truncate font-medium text-foreground">
                    {user.username}
                  </span>
                  <span className="mt-0.5 block truncate text-xs font-normal text-muted-foreground">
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
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem disabled={signingOut} onSelect={onSignOut}>
                    {signingOut ? (
                      <Spinner aria-hidden />
                    ) : (
                      <SignOutIcon aria-hidden />
                    )}
                    {signingOut ? t('chrome.signingOut') : t('chrome.signOut')}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
