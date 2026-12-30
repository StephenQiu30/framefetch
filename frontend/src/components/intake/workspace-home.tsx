import { RecentDownloads } from '@/components/downloads/recent-downloads';
import DownloadWorkspace from '@/components/intake/download-workspace';

import { WorkspaceFrame } from './workspace-frame';
export function WorkspaceHome() {
  return (
    <div
      className="inner-page flex flex-col gap-8 sm:gap-12"
      data-slot="workspace-home"
    >
      <WorkspaceFrame>
        <DownloadWorkspace />
        <RecentDownloads />
      </WorkspaceFrame>
    </div>
  );
}
