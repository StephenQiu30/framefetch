// @ts-ignore
/* eslint-disable */
import { request, type RequestOptions } from '@/api/request';

/** Status Never return raw source URLs or private storage identifiers. 返回值: Successful Response GET /api/downloads/${param0} */
export async function statusApiDownloadsJobIdGet(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: FramefetchApi.statusApiDownloadsJobIdGetParams,
  options?: RequestOptions
) {
  const { job_id: param0, ...queryParams } = params;
  return request<FramefetchApi.Download>(`/api/downloads/${param0}`, {
    method: 'GET',
    params: { ...queryParams },
    ...(options || {}),
  });
}
