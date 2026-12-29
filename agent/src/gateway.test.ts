import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Gateway, resolveModel } from './gateway.js';

const routes = [
  ['openai', 'https://api.openai.com/v1'],
  ['deepseek', 'https://api.deepseek.com'],
  ...['v3','coding/v3','plan/v3'].map(path => ['volcengine', 'https://ark.cn-beijing.volces.com/api/' + path]),
] as const;
const body = { model: 'custom-model', messages: [{ role: 'user', content: 'hello' }] };

function sse(delta: object, finish_reason = 'stop') {
  return new Response('data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] })
    + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}

for (const [engine, base] of routes) test('Pi routes ' + base, async () => {
  const apiKey = randomUUID();
  let calls = 0;
  const gateway = new Gateway(async (url, init) => {
    calls++;
    assert.equal(String(url), base + '/chat/completions');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + apiKey);
    assert.equal(init?.redirect, 'error');
    const payload = JSON.parse(String(init?.body));
    assert.deepEqual(payload.messages, body.messages);
    assert.equal(payload.stream, true);
    return sse({ content: 'ok' });
  });
  const result = await gateway.chat(engine!, base!, apiKey, body, new AbortController().signal);
  assert.equal(result.choices[0]?.message.content, 'ok');
  assert.equal(calls, 1);
});

test('reject cross-provider and nonofficial routes', () => {
  for (const base of ['https://api.deepseek.com','https://api.openai.com.evil/v1',
      'https://api.openai.com/v1?x', 'http://api.openai.com/v1', 'https://api.openai.com:8080/v1'])
    assert.throws(() => resolveModel('openai', base, 'custom'));
});

test('never retry on an upstream error or expose its body', async () => {
  let calls = 0;
  const gateway = new Gateway(async () => { calls++; return new Response('private', { status: 429 }); });
  await assert.rejects(gateway.chat('deepseek', routes[1][1], randomUUID(), body,
    new AbortController().signal), (e: Error) => !e.message.includes('private') && calls === 1);
  assert.equal(calls, 1);
});

import { createGateway } from './gateway.main.js';

test('private route handles catalog, tool calls, images and structured output', async () => {
  const key = randomUUID();
  const headers = { authorization: 'Bearer ' + key, 'x-engine': 'openai',
    'x-official-base': routes[0][1], 'content-type': 'application/json' };
  const payload = { ...body, messages: [{role: 'user', content: [
    { type: 'image_url', image_url: {url: 'data:image/png;base64,AA=='} },
  ]}], tools: [{ type: 'function', function: { name: 'inspect' } }],
    response_format: {type: 'json_schema', json_schema: {name: 'test', schema: {type:'object'}}} };
  let calls = 0;
  const app = await createGateway(new Gateway(async (url, init) => {
    calls++;
    if (String(url).endsWith('/models'))
      return Response.json({data: [{ id: 'custom', extra: 'private' }]});
    assert.deepEqual(JSON.parse(String(init?.body)), { ...payload, stream: true });
    return sse({ tool_calls: [{ index: 0, type: 'function', id: 'c1',
      function: { name: 'inspect', arguments: '{"index":1}' } }] }, 'tool_calls');
  }));
  try {
    await app.init();
    const url = '/internal/model';
    const catalog = await app.inject({ url, headers });
    assert.deepEqual(catalog.json(), { data: [{ id: 'custom' }] });
    const answer = await app.inject({ url, method: 'POST', headers, payload });
    assert.equal(answer.statusCode, 200);
    assert.equal(answer.json().choices[0].message.tool_calls[0].function.arguments, '{"index":1}');
    assert.equal(answer.body.includes(key), false);
    assert.equal((await app.inject({ url, method: 'POST', payload })).statusCode, 400);
    assert.equal(calls, 2);
  } finally { await app.close(); }
});

test('partial or malformed tool output cannot trigger tools', async () => {
  for (const reason of ['length', 'tool_calls']) {
    const gateway = new Gateway(async () => sse({tool_calls: [{ index: 0, id: 'x', type: 'function',
      function: {name: 'inspect', arguments: '{"n":'} }]}, reason));
    await assert.rejects(gateway.chat('openai', routes[0][1], randomUUID(), body,
      new AbortController().signal));
  }
});

test('cancelled requests have no network effect', async () => {
  let calls = 0;
  const gateway = new Gateway(async () => { calls++; return sse({ content: 'unexpected' }); });
  await assert.rejects(gateway.chat('deepseek', routes[1][1], randomUUID(), body, AbortSignal.abort()));
  assert.equal(calls, 0);
});
