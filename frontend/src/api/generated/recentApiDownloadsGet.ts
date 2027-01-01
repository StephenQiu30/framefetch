// @ts-ignore
/* eslint-disable */
import { request, type RequestOptions } from '@/api/request';

/** Recent List the latest successful downloads only for an explicitly dedicated owner instance. GET /api/downloads */
export async function recentApiDownloadsGet(options?: RequestOptions) {
  return request<FramefetchApi.RecentDownload[]>('/api/downloads', {
    method: 'GET',
    ...(options || {}),
  });
}
