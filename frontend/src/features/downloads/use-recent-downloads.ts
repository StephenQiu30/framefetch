import { useState, useEffect } from 'react';
import { recentApiDownloadsGet } from '@/api/generated/recentApiDownloadsGet';
import { RequestError } from '@/api/request';
import { jobPattern, validFile, type Job } from './contract';
type Item = FramefetchApi.RecentDownload;
export function useRecentDownloads(
  active: boolean,
  current: Job | undefined,
  onExit: () => void,
) {
  const [items, setItems] = useState<Item[] | null>();

  const [retry, setRetry] = useState(0);
  const id = current?.id;
  const terminal =
    current?.status === 'completed' || current?.status === 'failed';
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    recentApiDownloadsGet({ signal })
      .then((rows) => {
        if (signal.aborted) return;
        if (
          !Array.isArray(rows) ||
          rows.length > 4 ||
          rows.some(
            (row) =>
              !jobPattern.test(row.id) ||
              row.format !== 'MP4' ||
              !validFile(row.result) ||
              !Number.isFinite(Date.parse(row.accepted_at)),
          )
        )
          throw Error('Invalid history');
        setItems(rows);
      })
      .catch((error) => {
        if (signal.aborted) return;
        if (error instanceof RequestError && error.status === 401) {
          onExit();
          return;
        }
        setItems(null);
      });
    return () => controller.abort();
  }, [active, id, terminal, retry, onExit]);
  return { items, retry: () => setRetry((n) => n + 1) };
}
