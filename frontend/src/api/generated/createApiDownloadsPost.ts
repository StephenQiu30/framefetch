// @ts-ignore
/* eslint-disable */
import { request, type RequestOptions } from '@/api/request';

/** Create Return an identifier after the database commits. 返回值: Successful Response POST /api/downloads */
export async function createApiDownloadsPost(
  body: FramefetchApi.Link,
  options?: RequestOptions
) {
  return request<FramefetchApi.Accepted>('/api/downloads', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    data: body,
    ...(options || {}),
  });
}
