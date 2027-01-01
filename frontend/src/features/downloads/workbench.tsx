'use client';

import { useSearchParams } from 'next/navigation';
import { LogOut, ShieldAlert } from 'lucide-react';
import { BasicLayout } from '@/components/layout/basic-layout';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { useDownload } from './use-download';
import { VideoDetail } from './video-detail';
import { useRecentDownloads } from './use-recent-downloads';
import { RecentDownloads } from './recent-downloads';
import { useSession } from '@/features/access/use-session';
import { ImportPanel } from '@/features/imports/import-panel';

import { DownloadPanel } from './download-panel';
import { WorkspaceNav } from './workspace-nav';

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
  const video = searchParams.get('video');
  const tab =
    video !== null
      ? 'video'
      : selected === 'lookup' || (allowImport && selected === 'import')
        ? selected
        : 'create';
  const { closing, logout, error, exit } = useSession(expires);

  const create = useDownload(false, tab === 'create', exit);
  const lookup = useDownload(true, tab === 'lookup', exit);
  const history = useRecentDownloads(
    showHistory && (tab === 'create' || tab === 'video'),
    create.job,
    exit,
  );
  function navigate(nextTab: string) {
    window.history.replaceState(null, '', workspaceUrl(nextTab));
    document.getElementById('content')?.scrollIntoView({ block: 'start' });
  }
  if (closing)
    return (
      <main id="content" tabIndex={-1} role="status" className="p-10 text-sm">
        正在离开工作台…
      </main>
    );

  return (
    <Tabs value={tab} onValueChange={navigate} className="gap-0">
      <BasicLayout
        navigation={<WorkspaceNav allowImport={allowImport} />}
        action={
          expires !== null && (
            <Button
              size="lg"
              className="max-sm:size-11"
              onClick={logout}
              aria-label="退出登录"
            >
              <LogOut data-icon="inline-start" />
              <span className="max-sm:hidden">退出登录</span>
            </Button>
          )
        }
        onLookup={() => {
          navigate('lookup');
          document.getElementById('content')?.focus({ preventScroll: true });
        }}
        workspace
      >
        {error && (
          <Alert className="mb-4">
            <ShieldAlert />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {video !== null && (
          <VideoDetail
            key={video}
            id={video}
            history={history}
            showHistory={showHistory}
            onExit={exit}
            lookup={lookup}
            onSelect={() => {
              navigate('lookup');
              lookup.openJob(video);
            }}
          />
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
                value === 'create' &&
                tab === 'create' && <RecentDownloads {...history} />
              }
              allowImport={allowImport}
              onExit={exit}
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
            <ImportPanel active={tab === 'import'} onExit={exit} />
          </TabsContent>
        )}
      </BasicLayout>
    </Tabs>
  );
}
