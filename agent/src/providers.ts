import { HttpException } from '@nestjs/common';

import { profiles } from './profiles.js';

type Profile = typeof profiles[number];
type Data = Record<string, unknown>;
const tools = new Set(['probe_video', 'inspect_video_overview', 'inspect_video_frame', 'read_skill_resource']);
const common = ['engine', 'preset_id', 'model'];
const turn = [...common, 'messages', 'tools', 'tool_choice', 'schema'];

export function reject(status = 400): never { throw new HttpException('gateway_failed', status); }

function object(item: unknown): item is Data {
  return !!item && typeof item === 'object' && !Array.isArray(item);
}

function keys(data: Data, allowed: string[]) {
  return Object.keys(data).every(name => allowed.includes(name));
}

export function validModel(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 &&
    id === id.trim() && !/[\u0000-\u001f\u007f]/.test(id);
}

export function selectProfile(body: unknown, probe: boolean) {
  if (!object(body) || !keys(body, probe ? common : turn) || !validModel(body.model)) reject();
  const profile = profiles.find(p => p.id === body.preset_id && p.engine === body.engine);
  if (!profile) reject();
  return { profile, model: body.model, body };
}

function validPart(part: unknown) {
  if (!object(part)) return false;
  if (part.type === 'text') return keys(part, ['type', 'text']) && typeof part.text === 'string';
  if (part.type !== 'image_url' || !keys(part, ['type', 'image_url']) ||
      !object(part.image_url) || !keys(part.image_url, ['url'])) return false;
  const url = part.image_url.url;
  return typeof url === 'string' && /^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(url);
}

function validMessage(message: unknown) {
  if (!object(message)) return false;
  const content = message.content;
  switch (message.role) {
    case 'user':
      return keys(message, ['role', 'content']) && (typeof content === 'string' ||
        Array.isArray(content) && content.length > 0 && content.every(validPart));
    case 'system':
      return keys(message, ['role', 'content']) && typeof content === 'string';
    case 'tool':
      return keys(message, ['role', 'content', 'tool_call_id']) &&
        typeof message.tool_call_id === 'string' && typeof content === 'string';
    case 'assistant':
      return keys(message, ['role', 'content', 'tool_calls', 'reasoning_content']) &&
        (typeof content === 'string' || content === null && Array.isArray(message.tool_calls)) &&
        (message.reasoning_content === undefined || typeof message.reasoning_content === 'string') &&
        (message.tool_calls === undefined || Array.isArray(message.tool_calls) &&
          message.tool_calls.every(call => object(call) && typeof call.id === 'string' &&
            keys(call, ['id', 'function', 'type']) && call.type === 'function' &&
            object(call.function) && keys(call.function, ['name', 'arguments']) &&
            typeof call.function.name === 'string' && typeof call.function.arguments === 'string'));
    default: return false;
  }
}

export function providerTurn(profile: Profile, body: Data): Data {
  const { model, messages, schema, tool_choice: choice } = body;
  if (!Array.isArray(messages) || !messages.length || !messages.every(validMessage)) reject();
  const request: Data = { model, messages };
  if (body.tools !== undefined) {
    if (!Array.isArray(body.tools) || body.tools.length > tools.size || !body.tools.length) reject();
    const names = new Set<string>();
    for (const item of body.tools) {
      if (!object(item) || !keys(item, ['type', 'function']) || item.type !== 'function' ||
        !object(item.function) || !keys(item.function, ['name', 'description', 'parameters']) ||
        typeof item.function.name !== 'string' || !tools.has(item.function.name) ||
        names.has(item.function.name) || !object(item.function.parameters)) reject();
      names.add(item.function.name);
    }
    request.tools = body.tools;
  }
  if (choice !== undefined) {
    if (!body.tools || typeof choice !== 'string' || !['auto', 'required', 'none'].includes(choice)) reject();
    request.tool_choice = choice;
  }
  if (schema !== undefined) {
    if (!object(schema)) reject();
    if (profile.engine === 'deepseek') {
      request.response_format = { type: 'json_object' };
      const guide = JSON.stringify(schema);
      const supplied = messages.some(m => typeof m.content === 'string' ? m.content.includes(guide) :
        Array.isArray(m.content) && m.content.some((part: Data) =>
          typeof part.text === 'string' && part.text.includes(guide)));
      if (!supplied) request.messages = [
        { role: 'system', content: '请按以下 JSON Schema 仅输出合法 json 对象。\n' + guide }, ...messages,
      ];
    } else {
      request.response_format = { type: 'json_schema',
        json_schema: { name: 'framefetch_analysis', strict: true, schema } };
    }
  }
  return request;
}
