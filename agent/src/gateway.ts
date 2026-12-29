import { HttpException } from '@nestjs/common';
import type { StreamFn } from '@earendil-works/pi-agent-core';
import { normalizeContext, type Model } from '@earendil-works/pi-ai';
import { stream } from '@earendil-works/pi-ai/api/openai-completions';

type ChatModel = Model<'openai-completions'>;
const reject = (status: number): never => { throw new HttpException('gateway_failed', status); };

function verify(engine: string, base: string) {
  if (engine === 'openai' && base === 'https://api.openai.com/v1') return;
  if (engine === 'deepseek' && base === 'https://api.deepseek.com') return;
  if (engine === 'volcengine' && /^https:\/\/ark\.[a-z0-9-]+\.volces\.com\/api\/(coding\/|plan\/)?v3$/.test(base)) return;
  reject(400);
}

export function resolveModel(engine: string, base: string, id: string): ChatModel {
  verify(engine, base);
  if (typeof id !== 'string' || !id.trim() || id.length > 256) reject(400);
  return {
    provider: engine, baseUrl: base, api: 'openai-completions', id, name: id,
    input: engine === 'deepseek' ? ['text'] : ['text', 'image'], reasoning: false,
    contextWindow: 128000, maxTokens: 4096,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  };
}

async function bounded(response: Response, limit: number) {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    return reject([400,401,402,403,404,422,429].includes(response.status) ? response.status : 502);
  }
  let size = 0;
  const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > limit) return controller.error(new Error('response_limit'));
      controller.enqueue(chunk);
    },
  }));
  return new Response(body, { headers: { 'content-type': response.headers.get('content-type') ?? '' } });
}

export class Gateway {
  constructor(private readonly send: typeof fetch = globalThis.fetch) {}

  async models(engine: string, base: string, key: string, signal: AbortSignal) {
    verify(engine, base);
    if (!key.trim()) return reject(401);
    if (/\/(coding|plan)\/v3$/.test(base)) return reject(404);
    const response = await this.send(base + '/models', {
      headers: { authorization: 'Bearer ' + key }, redirect: 'error', signal,
    });
    const payload = await (await bounded(response, 2 * 1024 ** 2)).json() as { data?: unknown };
    if (!Array.isArray(payload.data)) return reject(502);
    return { data: payload.data.flatMap(item =>
      typeof item?.id === 'string' && item.id.length <= 256 ? [{ id: item.id }] : []).slice(0, 200) };
  }

  // One dispatch per reserved step. Neither SDK retries nor redirects are allowed.
  bind(model: ChatModel, key: string, body?: Record<string, unknown>) {
    verify(model.provider, model.baseUrl);
    if (!key.trim()) return reject(401);
    let status = 502;
    let dispatched = false;
    const run: StreamFn = (_, context, options) => stream(model, context, {
      ...options, apiKey: key, maxRetries: 0, cacheRetention: 'none',
      onPayload: body ? () => ({ ...body, model: model.id, stream: true }) : undefined,
      fetch: async (url, init) => {
        if (dispatched || String(url) !== model.baseUrl + '/chat/completions') return reject(400);
        dispatched = true;
        const response = await this.send(url, { ...init, redirect: 'error' });
        if (!response.ok && [400,401,402,403,404,422,429].includes(response.status)) status = response.status;
        return bounded(response, 16 * 1024 ** 2);
      },
    });
    return { run, errorStatus: () => status };
  }

  async chat(engine: string, base: string, key: string, body: Record<string, unknown>, signal: AbortSignal) {
    if (!body || !Array.isArray(body.messages) || !body.messages.length ||
        Object.keys(body).some(k => !['model','stream','messages','tools','tool_choice',
          'response_format','max_tokens','max_completion_tokens'].includes(k))) return reject(400);
    const model = resolveModel(engine, base, body.model as string);
    const call = this.bind(model, key, body);
    signal.throwIfAborted();
    const events = await call.run(model, normalizeContext({ messages: [] }), { signal });
    const output = await events.result();
    if (output.stopReason === 'error' || output.stopReason === 'aborted') return reject(call.errorStatus());
    const calls = output.content.filter(p => p.type === 'toolCall');
    if (calls.some(c => c.argumentsError) || output.rawStopReason !== (calls.length ? 'tool_calls' : 'stop'))
      return reject(424);
    const content = output.content.filter(p => p.type === 'text').map(p => p.text).join('');
    const reasoning = output.content.filter(p => p.type === 'thinking').map(p => p.thinking).join('');
    return { choices: [{ finish_reason: output.rawStopReason, message: {
      role: 'assistant', content: content || null,
      ...(reasoning && engine === 'deepseek' ? { reasoning_content: reasoning } : {}),
      ...(calls.length ? { tool_calls: calls.map(c => ({ id: c.id, type: 'function',
        function: { name: c.name, arguments: JSON.stringify(c.arguments) } })) } : {}),
    } }] };
  }
}
