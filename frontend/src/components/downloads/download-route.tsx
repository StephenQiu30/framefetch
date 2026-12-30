'use client';

import { useSearchParams } from 'next/navigation';

import AnalysisPanel from '@/components/analysis/analysis-panel';
import DownloadJobView from '@/components/downloads/download-job-view';
import MissingDownload from '@/components/downloads/missing-download';
import { PageNavigation } from '@/components/layout/page-navigation';

export default function DownloadRoute() {
  const searchParams = useSearchParams();
  const jobId = searchParams?.get('jobId')?.trim() ?? '';
  const analysisId = searchParams?.get('analysisId')?.trim() || undefined;
  const time = searchParams?.get('timeMs');
  const milliseconds = time && /^\d+$/.test(time) ? Number(time) : NaN;
  const initialTimeMs =
    analysisId && Number.isSafeInteger(milliseconds) ? milliseconds : undefined;
  if (jobId)
    return (
      <DownloadJobView
        key={jobId}
        jobId={jobId}
        analysisId={analysisId}
        initialTimeMs={initialTimeMs}
      />
    );
  if (analysisId)
    return (
      <div className="tool-detail">
        <PageNavigation fallbackHref="/history" />
        <AnalysisPanel
          downloadId={analysisId}
          analysisId={analysisId}
          playbackUnavailableReason="来源视频不可用，仍可查看分析结果。"
        />
      </div>
    );
  return <MissingDownload />;
}
