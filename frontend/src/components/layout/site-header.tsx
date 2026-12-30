'use client';

import { cn } from 'cn';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { AuthStatusCode, useAuth } from '@/components/auth/auth-provider';
import { QuickParseDialog } from '@/components/intake/quick-parse-dialog';
import { DesktopNavigation } from '@/components/layout/desktop-navigation';
import { HeaderAccount } from '@/components/layout/header-account';
import { LocaleToggle } from '@/components/layout/locale-toggle';
import { MobileNavigation } from '@/components/layout/mobile-navigation';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import GradualBlur from '@/components/react-bits/GradualBlur';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/i18n-provider';
import { displayError } from '@/lib/request-error';
import { isPublicPage } from '@/lib/site';

function BrandLink() {
  const t = useT();
  return (
    <Link
      aria-label={t('chrome.homeLabel')}
      className="focus-ring mr-auto inline-flex min-w-0 items-center gap-2 rounded-md text-lg font-semibold tracking-tight"
      href="/"
    >
      <Image
        alt=""
        aria-hidden
        className="size-8 shrink-0"
        height={32}
        // Always above the fold: lazy loading made the brand mark pop in
        // after every navigation.
        loading="eager"
        src="/logo.svg"
        width={32}
      />
      <span className="truncate max-sm:[&:lang(en)]:sr-only lg:max-xl:sr-only">
        {t('chrome.brand')}
      </span>
    </Link>
  );
}

function SiteHeader() {
  const t = useT();
  const { user, loading, status, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const pathname = usePathname() ?? '/';
  const router = useRouter();
  const publicPage = isPublicPage(pathname);
  const authView = pathname.startsWith('/user/');
  const headerAuthPending =
    !user && (loading || status === AuthStatusCode.Unknown);
  const publicView = publicPage && status === AuthStatusCode.Anonymous;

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
    <header
      data-slot="navbar"
      className="sticky top-0 z-40 shrink-0 border-b bg-background"
    >
      <div
        className={cn(
          'content-shell flex h-14 items-center gap-2 xl:gap-4',
          user ? 'lg:h-15' : 'lg:h-18',
        )}
      >
        <BrandLink />
        {!headerAuthPending && !authView && (
          <DesktopNavigation pathname={pathname} publicView={publicView} />
        )}
        <div
          aria-busy={(headerAuthPending && loading) || undefined}
          className="flex shrink-0 items-center justify-end gap-1 sm:gap-2"
          data-slot="header-actions"
        >
          {headerAuthPending ? (
            <div
              aria-hidden
              className="h-9 w-32"
              data-slot="header-auth-pending"
            />
          ) : (
            <>
              <div
                className={authView ? 'hidden' : 'hidden lg:block'}
                data-slot="header-quick-actions"
              >
                <QuickParseDialog />
              </div>
              <LocaleToggle />
              <ThemeToggle />
              {!authView && (
                <>
                  {publicView ? (
                    <>
                      <Button asChild variant="ghost">
                        <Link href="/user/login">{t('chrome.login')}</Link>
                      </Button>
                      <Button asChild className="hidden sm:inline-flex">
                        <Link href="/user/register">
                          {t('home.createAccount')}
                        </Link>
                      </Button>
                    </>
                  ) : (
                    <div className="hidden lg:block">
                      <HeaderAccount
                        loading={loading}
                        onSignOut={() => void handleSignOut()}
                        pathname={pathname}
                        signingOut={signingOut}
                        user={user}
                      />
                    </div>
                  )}
                  <MobileNavigation
                    loading={loading}
                    onSignOut={handleSignOut}
                    pathname={pathname}
                    signingOut={signingOut}
                    user={user}
                  />
                </>
              )}
            </>
          )}
        </div>
      </div>
      <GradualBlur
        autoHide
        className="hidden lg:motion-safe:block forced-colors:hidden print:hidden"
        duration={0.14}
        height="0.875rem"
        layers={3}
        position="top"
        strength={0.42}
        style={{ position: 'absolute', top: '100%' }}
        target="page"
        zIndex={0}
      />
    </header>
  );
}

export default SiteHeader;
