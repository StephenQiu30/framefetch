'use client';

import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { LogOut, ShieldAlert, Slash } from 'lucide-react';
import { Brand } from '@/components/brand';
import { DisplayMenu } from '@/components/display-menu';
import { DownloadGuide } from '@/components/download-guide';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';

import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { useDownload } from './use-download';
import { RecentDownloads } from './recent-downloads';
import { useSession } from '@/features/access/use-session';
import { ImportPanel } from '@/features/imports/import-panel';
import { cn } from '@/lib/utils';
import { DownloadPanel } from './download-panel';
import { WorkspaceNav } from './workspace-nav';

const container = 'mx-auto w-full max-w-[1200px] px-4 sm:px-6 lg:px-8';

function workspaceUrl(tab: string) {
  const params = new URLSearchParams();
  if (tab !== 'create') params.set('tab', tab);

  const query = params.toString();
  return query ? `/workspace?${query}` : '/workspace';
}

export function Workbench({
  expires,
  showHistory,
  allowImport,
}: {
  showHistory: boolean;
  expires: number | null;
  allowImport: boolean;
}) {
  const searchParams = useSearchParams();
  const selected = searchParams.get('tab');
  const tab =
    selected === 'lookup' || (allowImport && selected === 'import')
      ? selected
      : 'create';
  const [autoRefresh, setAutoRefresh] = useState(true);
  const { closing, logout, error, exit } = useSession(expires);
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);

  const create = useDownload(false, tab === 'create' && autoRefresh, exit);
  const lookup = useDownload(true, tab === 'lookup' && autoRefresh, exit);
  function navigate(nextTab: string) {
    window.history.replaceState(null, '', workspaceUrl(nextTab));
  }
  if (closing)
    return (
      <main id="content" tabIndex={-1} role="status" className="p-10 text-sm">
        正在离开工作台…
      </main>
    );

  return (
    <Tabs
      value={tab}
      onValueChange={navigate}
      className="h-dvh gap-0 overflow-hidden"
    >
      <header className="sticky top-0 z-30 bg-background/85 backdrop-blur-md">
        <div className={container}>
          <div className="flex flex-wrap items-center justify-between gap-x-2 sm:h-14 sm:flex-nowrap">
            <div className="flex h-14 min-w-0 items-center gap-2.5 sm:h-auto">
              <Brand />
              <Slash
                aria-hidden="true"
                className="size-3.5 shrink-0 text-guide max-sm:hidden"
              />
              <span className="truncate text-xs font-medium text-muted-foreground max-sm:sr-only">
                {expires === null ? '本机工作台' : '个人工作台'}
              </span>
            </div>

            <div className="order-2 flex items-center sm:order-3 sm:gap-0.5">
              <DownloadGuide compact />
              <DisplayMenu />
              {expires !== null && (
                <>
                  <Button
                    size="lg"
                    variant="ghost"
                    className="max-sm:size-11"
                    onClick={logout}
                    aria-label="退出登录"
                  >
                    <LogOut data-icon="inline-start" />
                    <span className="max-sm:hidden">退出登录</span>
                  </Button>
                </>
              )}
            </div>

            <div className="order-3 flex basis-full items-center sm:order-2 sm:basis-auto ">
              <WorkspaceNav allowImport={allowImport} />
            </div>
          </div>
        </div>
      </header>

      <main
        id="content"
        tabIndex={-1}
        className={cn(
          container,
          'flex min-h-0 flex-1 flex-col overflow-y-auto py-6 max-sm:py-4',
        )}
      >
        {error && (
          <Alert className="mb-4">
            <ShieldAlert />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {(['create', 'lookup'] as const).map((value) => (
          <TabsContent
            key={value}
            value={value}
            forceMount
            className="flex min-w-0 flex-1 flex-col data-[state=inactive]:hidden"
            hidden={tab !== value}
          >
            <DownloadPanel
              lookup={value === 'lookup'}
              active={tab === value}
              download={value === 'create' ? create : lookup}
              recent={
                showHistory &&
                value === 'create' && (
                  <RecentDownloads
                    active={tab === 'create'}
                    current={create.job}
                    lookup={lookup}
                    onExit={exit}
                    onSelect={(id) => {
                      navigate('lookup');
                      lookup.openJob(id);
                    }}
                  />
                )
              }
              allowImport={allowImport}

              onExit={exit}
              footer={footer}
            />
          </TabsContent>
        ))}
        {allowImport && (
          <TabsContent
            value="import"
            forceMount
            hidden={tab !== 'import'}
            className="min-w-0 flex-1 data-[state=inactive]:hidden"
          >
            <ImportPanel
              active={tab === 'import'}
              autoRefresh={autoRefresh}
              onExit={exit}
            />
          </TabsContent>
        )}
      </main>

      <footer className="sticky bottom-0 z-20 bg-background/85 backdrop-blur-md">
        <div
          className={cn(
            container,
            'flex min-h-11 items-center justify-between gap-3 py-1 text-xs text-muted-foreground',
          )}
        >
          <div className="flex items-center gap-2.5">
            <Label
              className="min-h-11 cursor-pointer gap-2 text-xs font-normal text-muted-foreground max-sm:-ml-2 max-sm:gap-1"
              htmlFor="auto-refresh"
            >
              <Switch
                id="auto-refresh"
                className="max-sm:box-content max-sm:bg-clip-content max-sm:p-3 max-sm:after:inset-0"
                checked={autoRefresh}
                onCheckedChange={setAutoRefresh}
                aria-describedby="refresh-hint"
              />
              <span>自动刷新</span>
            </Label>
            <span id="refresh-hint" className="sr-only">
              每 4 秒检查一次当前页签中排队或处理中的任务或素材。
            </span>
          </div>

          <div ref={setFooter} className="text-xs text-muted-foreground" />
        </div>
      </footer>
    </Tabs>
  );
}
