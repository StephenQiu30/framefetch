// @ts-ignore
/* eslint-disable */
import { request, type RequestOptions } from '@/api/request';

/** 返回值: Created POST /api/examples */
export async function createExample(
  body: FixtureApi.ExampleInput,
  options?: RequestOptions
) {
  return request<FixtureApi.Example>('/api/examples', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    data: body,
    ...(options || {}),
  });
}

/** 返回值: Read GET /api/examples/${param0} */
export async function getExample(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: FixtureApi.getExampleParams,
  options?: RequestOptions
) {
  const { id: param0, ...queryParams } = params;
  return request<FixtureApi.Example>(`/api/examples/${param0}`, {
    method: 'GET',
    params: {
      ...queryParams,
    },
    ...(options || {}),
  });
}
