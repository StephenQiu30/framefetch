import { HttpException } from '@nestjs/common';
import type { StreamFn } from '@earendil-works/pi-agent-core';
import type { Model } from '@earendil-works/pi-ai';
import { stream } from '@earendil-works/pi-ai/api/openai-completions';

import { profiles } from './profiles.js';
import { providerTurn, reject, selectProfile, validModel } from './providers.js';
import { PiStep } from './step.js';

type ChatModel = Model<'openai-completions'>;
function verify(engine: string, base: string) {
  if (!profiles.some(p => p.engine === engine && p.base === base)) reject();
}

export function resolveModel(engine: string, base: string, id: string): ChatModel {
  verify(engine, base);
  if (!validModel(id)) reject();
  return {
    provider: engine, baseUrl: base, api: 'openai-completions', id, name: id,
    input: engine === 'deepseek' && !/vision|-vl|vl-|omni/i.test(id) ? ['text'] : ['text', 'image'], reasoning: false,
    contextWindow: 128000, maxTokens: 4096,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  };
}

async function bounded(response: Response, limit: number) {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    return reject([400,401,402,403,404,405,422,429].includes(response.status) ? response.status : 502);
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
  constructor(private readonly send: typeof fetch = globalThis.fetch, private readonly pi = new PiStep()) {}

  async probe(input: unknown, key: string, signal: AbortSignal) {
    const { profile, model } = selectProfile(input, true);
    let catalog: boolean = profile.catalog;
    let models: string[] = [];
    signal.throwIfAborted();
    if (catalog) {
      try {
        const result = await this.models(profile.engine, profile.base, key, signal);
        models = [...new Set(result.data.map(item => item.id as string))];
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        if (![404, 405].includes(error.getStatus()))
          return { code: error.getStatus(), catalog: false, models };
        catalog = false;
      }
    }
    const completionLimit = profile.engine === 'openai' && /^(o1|o3|o4|gpt-5)/i.test(model)
      ? { max_completion_tokens: 16 } : { max_tokens: 16 };
    try {
      await this.chat(profile.engine, profile.base, key,
        { model, messages: [{ role: 'user', content: 'Reply with OK.' }], ...completionLimit }, signal);
      return { code: 200, catalog, models };
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      return { code: error.getStatus(), catalog, models };
    }
  }

  async turn(input: unknown, key: string, signal: AbortSignal) {
    const { profile, body } = selectProfile(input, false);
    return this.chat(profile.engine, profile.base, key, providerTurn(profile, body), signal);
  }

  private async models(engine: string, base: string, key: string, signal: AbortSignal) {
    verify(engine, base);
    if (!key.trim()) return reject(401);
    const response = await this.send(base + '/models', {
      headers: { authorization: 'Bearer ' + key }, redirect: 'error', signal,
    });
    const payload = await (await bounded(response, 2 * 1024 ** 2)).json() as { data?: unknown };
    if (!Array.isArray(payload.data)) return reject(502);
    return { data: payload.data.flatMap(item =>
      validModel(item?.id) && !item.id.includes(key) ? [{ id: item.id }] : []).slice(0, 200) };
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
        if (!response.ok && [400,401,402,403,404,405,422,429].includes(response.status)) status = response.status;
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
    const prompt = body.messages.find(message => message?.role === 'user')?.content;
    const text = Array.isArray(prompt) ? prompt.find(part => part?.type === 'text')?.text : prompt;
    // The stream adapter preserves the full validated multimodal transcript,
    // including tool receipts and the frozen schema.
    const output = await this.pi.turn(model, call.run, '', typeof text === 'string' ? text : '', signal)
      .catch(() => reject(call.errorStatus()));
    signal.throwIfAborted();
    if (output.stopReason === 'error' || output.stopReason === 'aborted') return reject(call.errorStatus());
    const calls = output.content.filter(p => p.type === 'toolCall');
    const allowed = new Set(Array.isArray(body.tools) && body.tool_choice !== 'none'
      ? body.tools.map(item => item.function.name) : []);
    if (calls.some(c => !allowed.has(c.name)) || new Set(calls.map(c => c.id)).size !== calls.length ||
        calls.some(c => !c.id?.trim() || !c.name?.trim() || c.argumentsError) || output.rawStopReason !== (calls.length ? 'tool_calls' : 'stop'))
      return reject(424);
    const content = output.content.filter(p => p.type === 'text').map(p => p.text).join('');
    const reasoning = output.content.filter(p => p.type === 'thinking').map(p => p.thinking).join('');
    if ((!content.trim() && !calls.length) || content.includes(key) || reasoning.includes(key) ||
        calls.some(c => JSON.stringify(c).includes(key))) reject(424);
    return { choices: [{ finish_reason: output.rawStopReason, message: {
      role: 'assistant', content: content || null,
      ...(reasoning && engine === 'deepseek' ? { reasoning_content: reasoning } : {}),
      ...(calls.length ? { tool_calls: calls.map(c => ({ id: c.id, type: 'function',
        function: { name: c.name, arguments: JSON.stringify(c.arguments) } })) } : {}),
    } }] };
  }
}
