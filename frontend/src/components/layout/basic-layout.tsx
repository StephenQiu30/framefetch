'use client';

import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { toast } from 'sonner';
import { AuthStatusCode, useAuth } from '@/components/auth/auth-provider';
import { QuickParseDialog } from '@/components/intake/quick-parse-dialog';
import { AppSidebar } from '@/components/layout/app-sidebar';
import { LocaleToggle } from '@/components/layout/locale-toggle';
import { NavigationHistoryProvider } from '@/components/layout/navigation-history';
import SiteFooter from '@/components/layout/site-footer';
import SiteHeader from '@/components/layout/site-header';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useT } from '@/lib/i18n/i18n-provider';
import { displayError } from '@/lib/request-error';

export function BasicLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '/';
  const router = useRouter();
  const t = useT();
  const { user, status, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  const authView = pathname.startsWith('/user/');
  const useAppShell =
    Boolean(user) && status === AuthStatusCode.Authenticated && !authView;
  const isLandingRoute = pathname === '/' && !useAppShell;

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
      router.replace('/user/login');
      router.refresh();
    } catch (error) {
      toast.error(displayError(error));
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <NavigationHistoryProvider currentPath={pathname}>
      <Button
        asChild
        className="fixed left-4 top-0 z-50 -translate-y-[150%] focus-visible:top-3 focus-visible:translate-y-0"
        size="lg"
      >
        <a href="#main-content">{t('chrome.skipToContent')}</a>
      </Button>

      {useAppShell && user ? (
        <div
          className="min-h-dvh bg-background text-foreground"
          data-shell="workspace"
          data-slot="basic-layout"
        >
          <TooltipProvider delayDuration={250}>
            <SidebarProvider defaultOpen>
              <AppSidebar
                onSignOut={() => void handleSignOut()}
                pathname={pathname}
                signingOut={signingOut}
                user={user}
              />
              <SidebarInset className="min-h-dvh min-w-0 bg-background">
                <header
                  className="sticky top-0 z-30 flex h-12 shrink-0 items-center gap-2 border-b border-border bg-background/80 px-3 backdrop-blur-xl sm:px-5"
                  data-slot="workspace-topbar"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <SidebarTrigger />
                    <Separator className="h-4" orientation="vertical" />
                    <span className="truncate text-xs font-medium tracking-[-0.01em] text-muted-foreground">
                      {t('chrome.workspace')}
                    </span>
                  </div>
                  <div
                    className="flex shrink-0 items-center gap-1.5"
                    data-slot="header-actions"
                  >
                    <QuickParseDialog trigger="bar" />
                    <LocaleToggle />
                    <ThemeToggle />
                  </div>
                </header>
                <main
                  className="mx-auto flex w-full max-w-6xl min-w-0 flex-1 flex-col px-4 py-6 sm:px-6 lg:px-8"
                  data-slot="basic-layout-main"
                  id="main-content"
                  tabIndex={-1}
                >
                  {children}
                </main>
              </SidebarInset>
            </SidebarProvider>
          </TooltipProvider>
        </div>
      ) : (
        <div
          className="flex min-h-dvh flex-col overflow-x-clip bg-background text-foreground"
          data-shell="public"
          data-slot="basic-layout"
        >
          <SiteHeader />
          <main
            className={
              isLandingRoute
                ? 'flex min-h-dvh min-w-0 flex-1 flex-col'
                : 'content-shell flex min-h-dvh min-w-0 flex-1 flex-col'
            }
            data-slot="basic-layout-main"
            id="main-content"
            tabIndex={-1}
          >
            {children}
          </main>
          <SiteFooter />
        </div>
      )}
    </NavigationHistoryProvider>
  );
}
