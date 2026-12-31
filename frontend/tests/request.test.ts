import { once } from 'node:events';
import { createServer } from 'node:http';
import axios from 'axios';
import { afterAll, beforeAll, expect, expectTypeOf, test } from 'vitest';

const requests: string[] = [];
const server = createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  requests.push([request.method, request.url, body].join(' ').trim());
  if (request.url?.includes('details=false') || body.includes('slow')) return;
  if (request.url?.endsWith('/disconnect')) return response.destroy();
  const rejected = request.url?.endsWith('/reject');
  response.writeHead(rejected ? 422 : request.method === 'POST' ? 202 : 200, {
    'content-type': 'application/json',
  });
  response.end(
    JSON.stringify(
      rejected
        ? { detail: 'private-fixture-marker' }
        : { id: 'demo', note: null },
    ),
  );
});

let api: typeof import('./generated/examples');
beforeAll(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('No local test port');
  const previous = axios.defaults.baseURL;
  try {
    axios.defaults.baseURL = 'http://127.0.0.1:' + address.port;
    api = await import('./generated/examples');
  } finally {
    axios.defaults.baseURL = previous;
  }
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

test('202 响应保留具体类型，路径、查询和 JSON 各自只传递一次', async () => {
  const result = await api.createExample({ label: 'demo' });
  expectTypeOf(result).toEqualTypeOf<{ id: string; note: string | null }>();
  expect(result).toEqual({ id: 'demo', note: null });
  expect(await api.getExample({ id: result.id, details: true })).toEqual(
    result,
  );
  expect(requests.slice(-2)).toEqual([
    'POST /api/examples {"label":"demo"}',
    'GET /api/examples/demo?details=true',
  ]);
});
test('拒绝与断线可区分，不泄露原始响应', async () => {
  const failure = await api
    .getExample({ id: 'reject' })
    .catch((error) => error);
  expect(failure).toMatchObject({ kind: 'http', status: 422 });
  expect(JSON.stringify(failure)).not.toContain('private-fixture-marker');
  await expect(api.getExample({ id: 'disconnect' })).rejects.toMatchObject({
    kind: 'network',
  });
});
test('提交超时不自动重放', async () => {
  const start = requests.length;
  await expect(
    api.createExample({ label: 'slow' }, { timeout: 150 }),
  ).rejects.toMatchObject({ kind: 'timeout' });
  expect(requests.slice(start)).toEqual([
    'POST /api/examples {"label":"slow"}',
  ]);
});
test('中断读取后能按原编号重查，无额外写请求', async () => {
  const controller = new AbortController();
  const start = requests.length;
  const received = once(server, 'request');
  const pending = api.getExample(
    { id: 'demo', details: false },
    { signal: controller.signal },
  );
  await received;
  controller.abort();
  await expect(pending).rejects.toMatchObject({ kind: 'canceled' });
  expect((await api.getExample({ id: 'demo' })).id).toBe('demo');
  expect(requests.slice(start)).toEqual([
    'GET /api/examples/demo?details=false',
    'GET /api/examples/demo',
  ]);
});
