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
  const result = await runtime.turn(model, (selected, context, options) => {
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
  assert.deepEqual(result.content, [{ type: 'text', text: '完成' }]);
  assert.equal(calls, 1);
});

test('cancellation before dispatch prevents any invocation', async () => {
  let calls = 0;
  await assert.rejects(runtime.turn(model, () => { calls++; throw Error(); },
    '分析', '文本', AbortSignal.abort()));
  assert.equal(calls, 0);
});

test('provider failure is sanitized and never retried', async () => {
  let calls = 0;
  await assert.rejects(runtime.turn(model, () => { calls++; throw Error('private'); },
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
  for (const invalid of ['"run_no":2,"run_no":1','"run_no":1.0','"run_no":1e0']) {
    assert.equal(parseReference(Buffer.from(JSON.stringify(ref).replace('"run_no":1', invalid))), null);
  }
});

test('Fastify distinguishes liveness and analysis readiness', async () => {
  delete process.env.ANALYSIS_ENABLED;
  const app = await createApp();
  try {
    await app.init();
    assert.equal((await app.inject({ url: '/health/live' })).statusCode, 200);
    assert.equal((await app.inject({ url: '/health/ready' })).statusCode, 503);
  } finally { await app.close(); }
});

test('analysis checks durable completion before committing the next position', async () => {
  const { deliver } = await import('./analysis.js');
  const id = '11111111-1111-4111-8111-111111111111';
  const value = Buffer.from(JSON.stringify({ schema_version: 1, event_id: id, aggregate_id: id,
    occurred_at: new Date().toISOString(), event_type: 'analysis.requested',
    payload: { job_id: id, run_id: id, run_no: 1, version: 0 } }));
  const events: string[] = [];
  let state: import('./preflight.js').Receipt = 'queued';
  const inspect = async () => state;
  const actions = {
    inspect,
    execute: async () => { events.push('execute'); },
    quarantine: async () => { events.push('dead'); },
    commit: async (next: string) => { events.push(next); },
  };
  const record = { value, offset: '99999999999999999' };
  const signal = new AbortController().signal;
  await assert.rejects(deliver(record, actions, signal), /unresolved/);
  assert.deepEqual(events, ['execute']);
  events.length = 0;
  actions.execute = async () => { events.push('execute'); state = 'published'; };
  await deliver(record, actions, signal);
  await deliver(record, actions, signal);
  assert.deepEqual(events, ['execute', '100000000000000000', '100000000000000000']);
  events.length = 0;
  for (const settled of ['terminal', 'stale'] as const) {
    state = settled;
    await deliver(record, actions, signal);
  }
  assert.deepEqual(events.splice(0), ['100000000000000000','100000000000000000']);
  state = 'pending';
  await assert.rejects(deliver(record, actions, signal), /pending/);
  assert.deepEqual(events, []);
  await deliver({ ...record, value: Buffer.from('invalid') }, actions, signal);
  assert.deepEqual(events, ['dead', '100000000000000000']);
  events.length = 0;
  actions.quarantine = async () => { throw Error('broker unavailable'); };
  await assert.rejects(deliver({ ...record, value: null }, actions, signal), /unavailable/);
  await assert.rejects(deliver(record, actions, AbortSignal.abort()));
  assert.deepEqual(events, []);
});
