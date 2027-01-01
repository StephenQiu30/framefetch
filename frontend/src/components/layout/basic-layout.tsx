import type { ReactNode } from 'react';
import { Brand } from '@/components/brand';
import { DisplayMenu } from '@/components/display-menu';
import { DownloadGuide } from '@/components/download-guide';
import { cn } from '@/lib/utils';
import { SiteFooter } from './site-footer';

const container =
  'mx-auto w-[calc(100%-2rem)] max-w-7xl sm:w-[calc(100%-3rem)] lg:w-[calc(100%-5rem)]';

interface LayoutProps {
  children: ReactNode;
  navigation: ReactNode;
  action?: ReactNode;
  workspace?: boolean;
  onLookup?: () => void;
}

function Header({
  navigation,
  action,
  workspace,
}: Pick<LayoutProps, 'navigation' | 'action'> & { workspace: boolean }) {
  return (
    <header className="sticky top-0 z-30 shrink-0 bg-background">
      <nav
        aria-label="主导航"
        className={cn(
          container,
          'flex min-h-14 flex-wrap items-center gap-x-1 md:min-h-16 md:gap-x-3',
        )}
      >
        <div className="mr-auto flex h-14 items-center">
          <Brand />
        </div>
        <div
          className={cn(
            'flex items-center',
            workspace && 'max-md:order-last max-md:basis-full',
          )}
        >
          {navigation}
        </div>
        <div className="flex items-center gap-0 md:gap-2">
          <DownloadGuide compact={workspace} />
          <DisplayMenu />
          {action}
        </div>
      </nav>
    </header>
  );
}

function Content({
  children,
  workspace,
}: {
  children: ReactNode;
  workspace: boolean;
}) {
  return (
    <main
      data-slot="content"
      id="content"
      tabIndex={-1}
      className={cn(
        container,
        'relative flex min-w-0 flex-auto flex-col outline-none',
        workspace && 'min-h-full shrink-0 py-6 sm:py-10',
      )}
    >
      {children}
    </main>
  );
}

export function BasicLayout({
  children,
  navigation,
  action,
  workspace = false,
  onLookup,
}: LayoutProps) {
  return (
    <div
      data-layout="basic"
      className={cn(
        'flex min-w-0 flex-col bg-background',
        workspace ? 'h-dvh overflow-hidden' : 'min-h-dvh overflow-x-clip',
      )}
    >
      <Header navigation={navigation} action={action} workspace={workspace} />
      <div
        data-slot="page-scroll"
        className={cn(
          'flex flex-1 flex-col',
          workspace && 'min-h-0 overflow-y-auto',
        )}
      >
        <Content workspace={workspace}>{children}</Content>
        <SiteFooter container={container} onLookup={onLookup} />
      </div>
    </div>
  );
}
