'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { LogOut, ShieldAlert, Slash } from 'lucide-react';
import { Brand } from '@/components/brand';
import { DisplayMenu } from '@/components/display-menu';
import { DownloadGuide } from '@/components/download-guide';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { useSession } from '@/features/access/use-session';
import { ImportPanel } from '@/features/imports/import-panel';
import { DownloadPanel } from './download-panel';
import { WorkspaceNav } from './workspace-nav';

const contentWidth = 'mx-auto w-full max-w-[1200px] px-4 sm:px-8 lg:px-10';

export function Workbench({
  expires,
  allowImport,
}: {
  expires: number | null;
  allowImport: boolean;
}) {
  const selected = useSearchParams().get('tab');
  const tab =
    selected === 'lookup' || (allowImport && selected === 'import')
      ? selected
      : 'create';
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
          value === 'create' ? '/workspace' : '/workspace?tab=' + value,
        );
      }}
      className="min-h-svh gap-0 bg-muted"
    >
      <header className="bg-background">
        <div className={contentWidth}>
          <div className="flex h-16 items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <Brand />
              <Slash
                aria-hidden="true"
                className="size-4 text-guide max-sm:hidden"
              />
              <span className="text-sm font-medium max-sm:sr-only">
                {expires === null ? '本机工作台' : '个人工作台'}
              </span>
            </div>
            <div className="flex items-center sm:gap-1">
              <DownloadGuide />
              <DisplayMenu />
              {expires !== null && (
                <>
                  <Separator
                    orientation="vertical"
                    className="mx-2 my-2 max-sm:hidden"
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
          </div>
          <div className="flex items-center justify-between gap-2 pb-1">
            <WorkspaceNav allowImport={allowImport} />
            <Label
              className="min-h-11 cursor-pointer gap-2.5 max-sm:-mr-3 max-sm:gap-0"
              htmlFor="auto-refresh"
            >
              <span className={allowImport ? 'max-[500px]:sr-only' : undefined}>
                自动刷新
              </span>
              <Switch
                id="auto-refresh"
                className="max-sm:box-content max-sm:bg-clip-content max-sm:p-3 max-sm:after:inset-0"
                checked={autoRefresh}
                onCheckedChange={setAutoRefresh}
                aria-describedby="refresh-hint"
              />
            </Label>
            <span id="refresh-hint" className="sr-only">
              每 4 秒检查一次当前页签中排队或处理中的任务或素材。
            </span>
          </div>
        </div>
        <Separator />
      </header>
      <main id="content" tabIndex={-1} className={contentWidth}>
        <div className="flex flex-col gap-5 pt-9 pb-16 max-sm:pt-6 max-sm:pb-6">
          {error && (
            <Alert>
              <ShieldAlert />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          {['create', 'lookup'].map((value) => (
            <TabsContent
              key={value}
              ref={value === 'lookup' ? lookupPanel : undefined}
              value={value}
              forceMount
              className="min-w-0 data-[state=inactive]:hidden"
              hidden={tab !== value}
            >
              <DownloadPanel
                lookup={value === 'lookup'}
                active={tab === value}
                autoRefresh={autoRefresh}
                allowImport={allowImport}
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
              className="min-w-0 data-[state=inactive]:hidden"
            >
              <ImportPanel
                active={tab === 'import'}
                autoRefresh={autoRefresh}
                onExit={exit}
              />
            </TabsContent>
          )}
        </div>
      </main>
    </Tabs>
  );
}
