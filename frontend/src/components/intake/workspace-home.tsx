import { RecentDownloads } from '@/components/downloads/recent-downloads';
import DownloadWorkspace from '@/components/intake/download-workspace';

export function WorkspaceHome() {
  return (
    <div
      className="inner-page flex min-w-0 flex-col gap-6 lg:gap-10"
      data-slot="workspace-home"
    >
      <DownloadWorkspace />
      <RecentDownloads />
    </div>
  );
}
