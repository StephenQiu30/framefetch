import test from 'node:test';
import assert from 'node:assert/strict';
import { createModels, createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { PiStep } from './step.js';
import { parseReference } from './preflight.js';
import { createApp } from './main.js';

const models = createModels();
models.setProvider(openaiProvider());
const model = models.getModel('openai', 'gpt-4.1')!;
const runtime = new PiStep();

test('Pi emits only the text of a completed response', async () => {
  let calls = 0;
  const result = await runtime.execute(model, (selected, context, options) => {
    calls++;
    assert.equal(options?.maxRetries, 0);
    const stream = createAssistantMessageEventStream();
    stream.push({ type: 'done', reason: 'stop', message: {
      role: 'assistant', api: selected.api, provider: selected.provider, model: selected.id,
      content: [{ type: 'text', text: '完成' }], stopReason: 'stop', timestamp: Date.now(),
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    } });
    return stream;
  }, '分析', '测试文本', new AbortController().signal);
  assert.equal(result, '完成');
  assert.equal(calls, 1);
});

test('cancellation before dispatch prevents any invocation', async () => {
  let calls = 0;
  await assert.rejects(runtime.execute(model, () => { calls++; throw Error(); },
    '分析', '文本', AbortSignal.abort()));
  assert.equal(calls, 0);
});

test('provider failure is sanitized and never retried', async () => {
  let calls = 0;
  await assert.rejects(runtime.execute(model, () => { calls++; throw Error('private'); },
    '分析', '文本', new AbortController().signal), /^Error: step_unconfirmed$/);
  assert.equal(calls, 1);
});

test('only accept exact run references', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const ref = { schema_version: 1, event_id: id, aggregate_id: id,
    occurred_at: new Date().toISOString(), event_type: 'analysis.requested',
    payload: { job_id: id, run_id: id, run_no: 1, version: 0 } };
  assert.equal(parseReference(Buffer.from(JSON.stringify(ref)))?.id, id);
  for (const extra of [{ run_no: 0 }, { prompt: 'x' }, { job_id: 'bad' }])
    assert.equal(parseReference(Buffer.from(JSON.stringify({ ...ref, payload: { ...ref.payload, ...extra } }))), null);
  assert.equal(parseReference(Buffer.alloc(513)), null);
});

test('Fastify distinguishes liveness and observer readiness', async () => {
  delete process.env.AGENT_DATABASE_URL;
  delete process.env.AGENT_KAFKA_BROKERS;
  const app = await createApp();
  try {
    await app.init();
    assert.equal((await app.inject({ url: '/health/live' })).statusCode, 200);
    assert.equal((await app.inject({ url: '/health/ready' })).statusCode, 503);
  } finally { await app.close(); }
});
import { Analysis } from './analysis.js';
import { Gateway } from './gateway.js';

test('replay, unknown and failed steps never resolve credentials', async () => {
  const analysis = new Analysis(runtime, new Gateway());
  const step = { key: 'test', engine: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1', binding: 'test',
    instructions: '分析', input: '文本', signal: new AbortController().signal };
  let calls = 0;
  const credential = async () => { calls++; throw Error(); };
  const complete = async () => { throw Error('unexpected write'); };
  assert.equal(await analysis.run({ begin: async () => ({ status: 'replay', value: '完成' }),
    complete }, step, credential), '完成');
  for (const status of ['unknown', 'failed'] as const)
    await assert.rejects(analysis.run({ begin: async () => ({ status }), complete },
      step, credential), new Error('step_' + status));
  assert.equal(calls, 0);
});
