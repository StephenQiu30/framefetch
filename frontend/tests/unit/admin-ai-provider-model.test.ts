import { describe, expect, it } from 'vitest';

import {
  endpointKindLabel,
  findMatchingPreset,
  inferModelSupportsVision,
  providerEngineDefaults,
  providerEngineLabel,
  providerPresetsForEngine,
} from '@/components/admin/admin-ai-providers/model';

describe('AI Provider editor model', () => {
  it('defaults to the 3 official API engines with api_key auth mode', () => {
    expect(providerEngineDefaults('volcengine')).toEqual({
      authMode: 'api_key',
      baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
      model: 'doubao-seed-2-0-lite',
    });
    expect(providerEngineDefaults('deepseek')).toEqual({
      authMode: 'api_key',
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-chat',
    });
    expect(providerEngineDefaults('openai')).toEqual({
      authMode: 'api_key',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4.1-mini',
    });
    expect(providerEngineLabel('volcengine')).toBe('火山引擎方舟');
    expect(providerEngineLabel('deepseek')).toBe('DeepSeek 官方');
    expect(providerEngineLabel('openai')).toBe('OpenAI 官方');
  });

  it('distinguishes Volcengine PAYG, Coding Plan, and Agent Plan presets', () => {
    const volcPresets = providerPresetsForEngine('volcengine');
    expect(volcPresets.map((item) => item.id)).toEqual([
      'volcengine-ark-v3',
      'volcengine-coding-v3',
      'volcengine-agent-v3',
    ]);
    expect(
      findMatchingPreset(
        'volcengine',
        'https://ark.cn-beijing.volces.com/api/coding/v3',
      )?.id,
    ).toBe('volcengine-coding-v3');
    expect(
      findMatchingPreset(
        'volcengine',
        'https://ark.cn-beijing.volces.com/api/plan/v3',
      )?.id,
    ).toBe('volcengine-agent-v3');
    expect(endpointKindLabel('coding_plan')).toBe('Coding Plan V3');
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
