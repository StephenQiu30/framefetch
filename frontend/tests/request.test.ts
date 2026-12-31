import { once } from 'node:events';
import { createServer } from 'node:http';
import axios from 'axios';
import { afterAll, beforeAll, expect, expectTypeOf, test } from 'vitest';

const requests: string[] = [];
const server = createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  requests.push([request.method, request.url, body].join(' ').trim());
  if (
    (request.url?.endsWith('/retry') &&
      requests.filter((line) => line === 'GET /api/downloads/retry').length ===
        1) ||
    body.includes('slow')
  )
    return;
  if (request.url?.endsWith('/disconnect')) return response.destroy();
  const rejected = request.url?.endsWith('/reject');
  response.writeHead(rejected ? 422 : request.method === 'POST' ? 202 : 200, {
    'content-type': 'application/json',
  });
  response.end(
    JSON.stringify(
      rejected
        ? { detail: 'private-fixture-marker' }
        : {
            id: request.url?.endsWith('/retry') ? 'retry' : 'demo',
            status: 'queued',
          },
    ),
  );
});

let create: typeof import('@/api/generated/createApiDownloadsPost').createApiDownloadsPost;
let status: typeof import('@/api/generated/statusApiDownloadsJobIdGet').statusApiDownloadsJobIdGet;
beforeAll(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('No local test port');
  const previous = axios.defaults.baseURL;
  try {
    axios.defaults.baseURL = 'http://127.0.0.1:' + address.port;
    ({ createApiDownloadsPost: create } =
      await import('@/api/generated/createApiDownloadsPost'));
    ({ statusApiDownloadsJobIdGet: status } =
      await import('@/api/generated/statusApiDownloadsJobIdGet'));
  } finally {
    axios.defaults.baseURL = previous;
  }
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

test('202 响应保留具体类型，路径和 JSON 各自只传递一次', async () => {
  const result = await create({ url: 'https://example.org/video' });
  expectTypeOf(result).toEqualTypeOf<{ id: string; status: string }>();
  expectTypeOf<FramefetchApi.Download['fps']>().toEqualTypeOf<number | null>();
  expect(result).toEqual({ id: 'demo', status: 'queued' });
  expect(await status({ job_id: result.id })).toEqual(result);
  expect(requests.slice(-2)).toEqual([
    'POST /api/downloads {"url":"https://example.org/video"}',
    'GET /api/downloads/demo',
  ]);
});
test('拒绝与断线可区分，不泄露原始响应', async () => {
  const failure = await status({ job_id: 'reject' }).catch((error) => error);
  expect(failure).toMatchObject({ kind: 'http', status: 422 });
  expect(JSON.stringify(failure)).not.toContain('private-fixture-marker');
  await expect(status({ job_id: 'disconnect' })).rejects.toMatchObject({
    kind: 'network',
  });
});
test('提交超时不自动重放', async () => {
  const start = requests.length;
  await expect(
    create({ url: 'https://example.org/slow' }, { timeout: 150 }),
  ).rejects.toMatchObject({ kind: 'timeout' });
  expect(requests.slice(start)).toEqual([
    'POST /api/downloads {"url":"https://example.org/slow"}',
  ]);
});
test('中断读取后能按原编号重查，无额外写请求', async () => {
  const controller = new AbortController();
  const start = requests.length;
  const received = once(server, 'request');
  const pending = status({ job_id: 'retry' }, { signal: controller.signal });
  await received;
  controller.abort();
  await expect(pending).rejects.toMatchObject({ kind: 'canceled' });
  expect((await status({ job_id: 'retry' })).id).toBe('retry');
  expect(requests.slice(start)).toEqual([
    'GET /api/downloads/retry',
    'GET /api/downloads/retry',
  ]);
});
