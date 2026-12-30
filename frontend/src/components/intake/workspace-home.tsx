import { RecentDownloads } from '@/components/downloads/recent-downloads';
import DownloadWorkspace from '@/components/intake/download-workspace';
import { Separator } from '@/components/ui/separator';

export function WorkspaceHome() {
  return (
    <div
      className="inner-page flex min-w-0 flex-col gap-7 lg:gap-10"
      data-slot="workspace-home"
    >
      <DownloadWorkspace />
      <Separator />
      <RecentDownloads />
    </div>
  );
}
