import { RecentDownloads } from '@/components/downloads/recent-downloads';
import DownloadWorkspace from '@/components/intake/download-workspace';

import { WorkspaceCard } from '@/components/layout/workspace-card';

export function WorkspaceHome() {
  return (
    <div
      className="tool-page flex flex-1 flex-col gap-8"
      data-slot="workspace-home"
    >
      <WorkspaceCard>
        <DownloadWorkspace />
      </WorkspaceCard>
      <RecentDownloads />
    </div>
  );
}
