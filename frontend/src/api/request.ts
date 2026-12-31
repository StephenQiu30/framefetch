import axios, { type AxiosRequestConfig } from 'axios';

export type RequestOptions = Pick<AxiosRequestConfig, 'signal' | 'timeout'>;

type FailureKind = 'canceled' | 'timeout' | 'network' | 'http';

export class RequestError extends Error {
  constructor(
    readonly kind: FailureKind,
    readonly status?: number,
  ) {
    super(kind);
    this.name = 'RequestError';
  }
}

const client = axios.create({ timeout: 15000, allowAbsoluteUrls: false });

/** 只处理 JSON 传输，不把含请求体或凭据的 Axios 错误交给视图。 */
export async function request<T>(
  url: string,
  options: RequestOptions &
    Pick<AxiosRequestConfig, 'method' | 'params' | 'data' | 'headers'>,
): Promise<T> {
  try {
    const response = await client.request<T>({ ...options, url });
    return response.data;
  } catch (error: unknown) {
    if (axios.isCancel(error)) throw new RequestError('canceled');
    if (!axios.isAxiosError(error)) throw error;
    if (error.response) throw new RequestError('http', error.response.status);
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
      throw new RequestError('timeout');
    }
    throw new RequestError('network');
  }
}
