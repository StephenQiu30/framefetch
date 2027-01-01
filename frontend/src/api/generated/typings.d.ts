declare namespace FramefetchApi {
  type Accepted = {
    /** Id */
    id: string;
    /** Status */
    status: string;
  };

  type Download = {
    /** Id */
    id: string;
    /** Status */
    status: 'queued' | 'running' | 'completed' | 'failed';
    /** Retries */
    retries: number;
    /** Error */
    error: string | null;
    /** Failures */
    failures: Failure[];
    /** Delivery */
    delivery: 'single' | 'merged' | null;
    /** Fps */
    fps: number | null;
    result: FileSummary | null;
  };

  type Error = {
    /** Detail */
    detail: string;
  };

  type Failure = {
    /** Stage */
    stage: string;
    /** Reason */
    reason: string;
  };

  type FileSummary = {
    /** Size */
    size: number;
    /** Duration */
    duration: number;
    /** Width */
    width: number;
    /** Height */
    height: number;
    /** Sha256 */
    sha256: string;
  };

  type Link = {
    /** Url */
    url: string;
  };

  type RecentDownload = {
    /** Id */
    id: string;
    /** Title */
    title: string | null;
    /** Poster */
    poster: string | null;
    /** Format */
    format: string;
    result: FileSummary;
    /** Accepted At */
    accepted_at: string;
    /** Platform */
    platform: string | null;
  };

  type statusApiDownloadsJobIdGetParams = {
    job_id: string;
  };
}
