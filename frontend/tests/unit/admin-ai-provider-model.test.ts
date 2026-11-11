import { describe, expect, it } from 'vitest';

import {
  ENGINE_ORDER,
  endpointKindLabel,
  inferModelSupportsVision,
  pickInitialEngine,
  providerEngineLabel,
  providerPresetsForEngine,
  structuredOutputLabel,
} from '@/components/admin/admin-ai-providers/model';

describe('AI service configuration model', () => {
  it('exposes the 3 built-in official services in fixed order', () => {
    expect(ENGINE_ORDER).toEqual(['volcengine', 'deepseek', 'openai']);
    expect(providerEngineLabel('volcengine')).toBe('火山引擎方舟');
    expect(providerEngineLabel('deepseek')).toBe('DeepSeek');
    expect(providerEngineLabel('openai')).toBe('OpenAI');
    expect(providerPresetsForEngine('volcengine').map((p) => p.id)).toEqual([
      'volcengine-ark-v3',
      'volcengine-coding-v3',
      'volcengine-agent-v3',
    ]);
    expect(endpointKindLabel('coding_plan')).toBe('Coding Plan V3');
    expect(structuredOutputLabel('json_schema')).toBe('严格 JSON Schema');
    expect(structuredOutputLabel('json_object')).toBe('JSON Object');
  });

  it('picks active engine first, then configured, then first service', () => {
    const base = {
      credential_configured: false,
      is_active: false,
      preset_id: 'volcengine-ark-v3',
      base_url: 'https://ark.cn-beijing.volces.com/api/v3',
      model: 'doubao-seed-2-0-lite',
      supports_vision: true,
      supports_models_endpoint: true,
      structured_output_mode: 'json_schema' as const,
      presets: [],
      updated_at: null,
    };
    const items: API.AiProviderProfileResponse[] = [
      { ...base, engine: 'volcengine', display_name: '火山引擎方舟' },
      {
        ...base,
        engine: 'deepseek',
        display_name: 'DeepSeek',
        credential_configured: true,
        is_active: true,
      },
      { ...base, engine: 'openai', display_name: 'OpenAI' },
    ];
    expect(pickInitialEngine(items)).toBe('deepseek');
    expect(pickInitialEngine(items, 'openai')).toBe('openai');
  });

  it('infers vision vs text-only capability cleanly without locking custom endpoints', () => {
    expect(
      inferModelSupportsVision(
        'volcengine',
        'doubao-seed-2-0-lite',
        'https://ark.cn-beijing.volces.com/api/v3',
      ),
    ).toEqual({ supportsVision: true, uncertain: false });
    expect(
      inferModelSupportsVision(
        'volcengine',
        'ep-2026040100000-abc',
        'https://ark.cn-beijing.volces.com/api/v3',
      ),
    ).toEqual({ supportsVision: true, uncertain: true });
    expect(
      inferModelSupportsVision(
        'deepseek',
        'deepseek-chat',
        'https://api.deepseek.com',
      ),
    ).toEqual({ supportsVision: false, uncertain: false });
    expect(
      inferModelSupportsVision(
        'openai',
        'o3-mini',
        'https://api.openai.com/v1',
      ),
    ).toEqual({ supportsVision: false, uncertain: false });
  });
});
