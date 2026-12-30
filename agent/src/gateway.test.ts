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

test('private turn handles tool calls, embedded images and strict structured output', async () => {
  const key = randomUUID();
  const headers = { authorization: 'Bearer ' + key };
  const messages = [{ role: 'user', content: [
    { type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } },
  ] }];
  const tools = [{ type: 'function', function: { name: 'probe_video', parameters: { type: 'object' } } }];
  const schema = { type: 'object' };
  const payload = { engine: 'openai', preset_id: 'openai-official', model: body.model, messages, tools, schema };
  let calls = 0;
  const app = await createGateway(new Gateway(async (url, init) => {
    calls++;
    assert.equal(String(url), routes[0][1] + '/chat/completions');
    assert.deepEqual(JSON.parse(String(init?.body)), { model: body.model, messages, tools, stream: true,
      response_format: { type: 'json_schema', json_schema: { name: 'framefetch_analysis', strict: true, schema } } });
    return sse({ tool_calls: [{ index: 0, type: 'function', id: 'c1',
      function: { name: 'probe_video', arguments: '{"index":1}' } }] }, 'tool_calls');
  }));
  try {
    await app.init();
    const url = '/internal/turn';
    const answer = await app.inject({ url, method: 'POST', headers, payload });
    assert.equal(answer.statusCode, 200);
    assert.equal(answer.json().choices[0].message.tool_calls[0].function.arguments, '{"index":1}');
    assert.equal(answer.body.includes(key), false);
    assert.equal((await app.inject({ url, method: 'POST', payload })).statusCode, 400);
    assert.equal(calls, 1);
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

test('agent owns the official probe and suppresses charged traffic after catalog rejection', async () => {
  const key = randomUUID();
  const payload = { engine: 'openai', preset_id: 'openai-official', model: 'gpt-5' };
  const headers = { authorization: 'Bearer ' + key };
  const seen: string[] = [];
  let reject = false;
  const app = await createGateway(new Gateway(async (url, init) => {
    seen.push(String(url));
    if (reject) return new Response(key, { status: 401 });
    if (String(url).endsWith('/models')) return Response.json({ data: [
      { id: 'gpt-5' }, { id: 'gpt-5' }, { id: ' ' }, { id: key },
    ] });
    const request = JSON.parse(String(init?.body));
    assert.equal(request.max_completion_tokens, 16);
    assert.equal(request.max_tokens, undefined);
    return sse({ content: 'OK' });
  }));
  try {
    await app.init();
    const url = '/internal/probe';
    const answer = await app.inject({ url, method: 'POST', headers, payload });
    assert.equal(answer.statusCode, 200);
    assert.deepEqual(answer.json(), { code: 200, catalog: true, models: ['gpt-5'] });
    assert.deepEqual(seen, ['https://api.openai.com/v1/models', 'https://api.openai.com/v1/chat/completions']);
    reject = true;
    const bad = await app.inject({ url, method: 'POST', headers, payload });
    assert.equal(bad.json().code, 401);
    assert.ok(!bad.body.includes(key));
    assert.equal(seen.length, 3);
  } finally { await app.close(); }
});

test('native turn accepts only frozen routes and the agent constructs provider payloads', async () => {
  const headers = { authorization: 'Bearer ' + randomUUID() };
  const payload = { engine: 'deepseek', preset_id: 'deepseek-official', model: 'deepseek-chat',
    messages: body.messages, schema: { type: 'object' } };
  let sent = 0;
  const app = await createGateway(new Gateway(async (url, init) => {
    sent++;
    assert.equal(String(url), 'https://api.deepseek.com/chat/completions');
    const request = JSON.parse(String(init?.body));
    assert.deepEqual(request.response_format, { type: 'json_object' });
    assert.match(request.messages[0].content, /JSON Schema/);
    assert.equal(request.schema, undefined);
    assert.equal(request.engine, undefined);
    return sse({ content: '{"done":true}' });
  }));
  try {
    await app.init();
    const url = '/internal/turn';
    const response = await app.inject({ url, method: 'POST', headers, payload });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().choices[0].message.content, '{"done":true}');
    for (const extra of [
      { preset_id: 'openai-official' }, { base_url: routes[0][1] }, { stream: true },
      { messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://example.com' } }] }] },
      { tools: [{ type: 'function', function: { name: 'shell' } }] },
    ]) {
      const rejected = await app.inject({ url, method: 'POST', headers, payload: { ...payload, ...extra } });
      assert.equal(rejected.statusCode, 400);
    }
    assert.equal((await app.inject({url: '/internal/model',method:'POST',headers,payload})).statusCode,404);
    assert.equal(sent, 1);
  } finally { await app.close(); }
});

test('each Ark preset keeps its path and plan keys never reach the model catalog', async () => {
  for (const [preset_id, path, catalog] of [
    ['volcengine-ark-v3', 'v3', true],
    ['volcengine-coding-v3', 'coding/v3', false],
    ['volcengine-agent-v3', 'plan/v3', false],
  ] as const) {
    const seen: string[] = [];
    const gateway = new Gateway(async (url, init) => {
      seen.push(String(url));
      if (String(url).endsWith('/models')) return Response.json({ data: [{ id: 'custom-model' }] });
      assert.equal(JSON.parse(String(init?.body)).max_tokens, 16);
      return sse({ content: 'OK' });
    });
    const answer = await gateway.probe({ engine: 'volcengine', model: body.model, preset_id },
      randomUUID(), new AbortController().signal);
    assert.equal(answer.code, 200);
    const base = 'https://ark.cn-beijing.volces.com/api/' + path;
    assert.deepEqual(seen, [...(catalog ? [base + '/models'] : []), base + '/chat/completions']);
    assert.equal(answer.catalog, catalog);
  }
});

test('tool proposals outside the authorised turn and credential echoes fail closed', async () => {
  const key = randomUUID();
  for (const result of [
    () => sse({ content: 'echo ' + key }),
    () => sse({ tool_calls: [{ index: 0, id: 'c1', type: 'function',
      function: { name: 'probe_video', arguments: '{}' } }] }, 'tool_calls'),
  ]) {
    const gateway = new Gateway(async () => result());
    await assert.rejects(gateway.turn({ ...body, engine: 'openai', preset_id: 'openai-official' },
      key, new AbortController().signal), (e: Error) => !String(e).includes(key));
  }
});

test('aborting a pending native turn closes its only upstream request', async () => {
  let calls = 0;
  const cancel = new AbortController();
  let notify!: () => void;
  const started = new Promise<void>(resolve => { notify = resolve; });
  let closed = false;
  const gateway = new Gateway(async (_, init) => {
    calls++;
    notify();
    return new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener('abort', () => { closed = true; reject(new Error('cancelled')); }, { once: true });
    });
  });
  const response = gateway.turn({ ...body, engine: 'openai', preset_id: 'openai-official' }, randomUUID(), cancel.signal);
  await started;
  cancel.abort();
  await assert.rejects(response);
  assert.equal(calls, 1);
  assert.ok(closed);
});
