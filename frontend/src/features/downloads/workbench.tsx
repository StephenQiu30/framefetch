'use client';

import { useSearchParams } from 'next/navigation';
import { LogOut, ShieldAlert } from 'lucide-react';
import { Brand } from '@/components/brand';
import { DisplayMenu } from '@/components/display-menu';
import { DownloadGuide } from '@/components/download-guide';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { useSession } from '@/features/access/use-session';
import { DownloadPanel } from './download-panel';
import { WorkspaceNav } from './workspace-nav';

export function Workbench({ expires }: { expires: number | null }) {
  const tab = useSearchParams().get('tab') === 'lookup' ? 'lookup' : 'create';
  const { closing, logout, error, exit } = useSession(expires);
  if (closing)
    return (
      <main id="content" tabIndex={-1} role="status" className="p-10 text-sm">
        正在离开工作台…
      </main>
    );
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        // Only the tab can be bookmarked. Never serialize a URL or a task ID.
        window.history.replaceState(
          null,
          '',
          value === 'lookup' ? '/workspace?tab=lookup' : '/workspace',
        );
      }}
      className="relative isolate min-h-svh gap-0"
    >
      <header>
        <div className="mx-auto flex min-h-16 max-w-[1440px] flex-wrap items-center gap-x-9 px-10 max-sm:gap-x-3 max-sm:px-5">
          <div className="flex h-16 items-center">
            <Brand />
          </div>
          <div className="max-sm:order-last max-sm:w-full max-sm:pb-1">
            <WorkspaceNav />
          </div>
          <div className="ml-auto flex items-center gap-1">
            <DownloadGuide compact />
            <DisplayMenu />
            {expires !== null && (
              <Button
                size="icon-lg"
                variant="ghost"
                className="max-sm:size-11"
                onClick={logout}
                aria-label="退出登录"
                title="退出登录"
              >
                <LogOut />
              </Button>
            )}
          </div>
        </div>
        <Separator />
      </header>
      <main
        id="content"
        tabIndex={-1}
        className="mx-auto w-full max-w-[896px] flex-1 px-10 pt-[clamp(48px,9vh,112px)] pb-20 max-sm:px-5 max-sm:pt-5"
      >
        {error && (
          <Alert className="mb-4" variant="destructive">
            <ShieldAlert />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {['create', 'lookup'].map((value) => (
          <TabsContent
            key={value}
            value={value}
            forceMount
            className="data-[state=inactive]:hidden"
            hidden={tab !== value}
          >
            <DownloadPanel
              lookup={value === 'lookup'}
              active={tab === value}
              onExit={exit}
            />
          </TabsContent>
        ))}
      </main>
      <footer className="mx-auto flex w-full max-w-[1440px] items-center justify-between px-10 pb-6 text-xs text-muted-foreground max-sm:px-5">
        <span>帧取 · {expires ? '个人工作台' : '本机工作台'}</span>
        <span className="font-mono">Framefetch</span>
      </footer>
    </Tabs>
  );
}
