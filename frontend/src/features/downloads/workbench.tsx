'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Focus, LayoutGrid, LogOut, ShieldAlert, Slash } from 'lucide-react';
import { Brand } from '@/components/brand';
import { DisplayMenu } from '@/components/display-menu';
import { DownloadGuide } from '@/components/download-guide';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useSession } from '@/features/access/use-session';
import { ImportPanel } from '@/features/imports/import-panel';
import { cn } from '@/lib/utils';
import { DownloadPanel, type WorkspaceView } from './download-panel';
import { WorkspaceNav } from './workspace-nav';

const container = 'mx-auto w-full max-w-[1200px] px-4 sm:px-6 lg:px-8';

function workspaceUrl(tab: string, view: WorkspaceView) {
  const params = new URLSearchParams();
  if (tab !== 'create') params.set('tab', tab);
  if (view === 'tools') params.set('view', 'tools');
  const query = params.toString();
  return query ? `/workspace?${query}` : '/workspace';
}

export function Workbench({
  expires,
  allowImport,
}: {
  expires: number | null;
  allowImport: boolean;
}) {
  const searchParams = useSearchParams();
  const selected = searchParams.get('tab');
  const tab =
    selected === 'lookup' || (allowImport && selected === 'import')
      ? selected
      : 'create';
  const view: WorkspaceView =
    searchParams.get('view') === 'tools' ? 'tools' : 'focus';
  const [autoRefresh, setAutoRefresh] = useState(true);
  const { closing, logout, error, exit } = useSession(expires);
  const lookupPanel = useRef<HTMLDivElement>(null);
  const focusLookup = useRef(false);

  useEffect(() => {
    // The shortcut goes straight to input. Arrow-key navigation stays on the tabs.
    if (tab === 'lookup' && focusLookup.current) {
      focusLookup.current = false;
      lookupPanel.current?.querySelector('input')?.focus();
    }
  }, [tab]);

  function navigate(nextTab: string, nextView: WorkspaceView) {
    // Only tab and layout mode live in the URL. Never serialize URLs or task IDs.
    window.history.replaceState(null, '', workspaceUrl(nextTab, nextView));
  }

  if (closing)
    return (
      <main id="content" tabIndex={-1} role="status" className="p-10 text-sm">
        正在离开工作台…
      </main>
    );

  const toggleViewLabel =
    view === 'focus' ? '切换到工具布局' : '切换到极简模式';

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => navigate(value, view)}
      className={cn(
        'min-h-svh gap-0',
        view === 'tools' ? 'bg-muted/40' : 'bg-background',
      )}
    >
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/85 backdrop-blur-md">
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
              {tab !== 'import' && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-lg"
                      className="transition-transform duration-150 ease-[var(--ease-out-expo)] active:scale-[0.97] max-sm:size-11"
                      aria-label={toggleViewLabel}
                      aria-pressed={view === 'tools'}
                      onClick={() =>
                        navigate(tab, view === 'focus' ? 'tools' : 'focus')
                      }
                    >
                      {view === 'focus' ? (
                        <LayoutGrid aria-hidden="true" />
                      ) : (
                        <Focus aria-hidden="true" />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{toggleViewLabel}</TooltipContent>
                </Tooltip>
              )}
              <DownloadGuide compact />
              <DisplayMenu />
              {expires !== null && (
                <>
                  <Separator
                    orientation="vertical"
                    className="mx-1.5 my-2.5 max-sm:hidden"
                  />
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

            <div className="order-3 flex basis-full items-center border-t border-border/60 sm:order-2 sm:basis-auto sm:border-t-0">
              <WorkspaceNav allowImport={allowImport} />
            </div>
          </div>
        </div>
      </header>

      <main
        id="content"
        tabIndex={-1}
        className={cn(container, 'flex flex-1 flex-col py-6 max-sm:py-4')}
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
            ref={value === 'lookup' ? lookupPanel : undefined}
            value={value}
            forceMount
            className="flex min-w-0 flex-1 flex-col data-[state=inactive]:hidden"
            hidden={tab !== value}
          >
            <DownloadPanel
              lookup={value === 'lookup'}
              active={tab === value}
              autoRefresh={autoRefresh}
              allowImport={allowImport}
              view={view}
              onExit={exit}
              onLookup={() => {
                focusLookup.current = true;
              }}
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

      <footer className="sticky bottom-0 z-20 border-t border-border/80 bg-background/85 backdrop-blur-md">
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

          <div className="flex min-w-0 items-center gap-2 truncate">
            {tab !== 'import' && (
              <span className="rounded-md border border-border/80 bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-foreground/80">
                {view === 'focus' ? '极简模式' : '工具布局'}
              </span>
            )}
            <span className="truncate max-sm:hidden">
              仅限有权保存的公开单条视频 · MP4
            </span>
          </div>
        </div>
      </footer>
    </Tabs>
  );
}
