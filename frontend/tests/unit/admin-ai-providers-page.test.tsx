import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AiProviderScreen } from '@/components/admin/admin-ai-providers/ai-provider-screen';
import { AiServiceConfigurator } from '@/components/admin/admin-ai-providers/ai-service-configurator';
import {
  createDraftFromService,
  providerPresetsForEngine,
} from '@/components/admin/admin-ai-providers/model';

describe('administrator AI service screen', () => {
  it('renders all 3 built-in official services directly without empty state blockers', () => {
    const onSelect = vi.fn();
    const onActivate = vi.fn();
    const services = threeServices();

    render(
      <AiProviderScreen
        activating={false}
        agentAvailable={false}
        clearTarget={null}
        clearing={false}
        draft={createDraftFromService(services[0])}
        error=""
        items={services}
        loading={false}
        onActivate={onActivate}
        onClearCancel={vi.fn()}
        onClearConfirm={vi.fn()}
        onClearRequest={vi.fn()}
        onDraftChange={vi.fn()}
        onRetry={vi.fn()}
        onSave={vi.fn()}
        onSelect={onSelect}
        onTest={vi.fn()}
        selectedEngine="volcengine"
      />,
    );

    expect(
      screen.getByRole('heading', { level: 1, name: 'AI 服务' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Worker 离线')).toBeInTheDocument();

    const selector = screen.getByRole('region', { name: '官方 AI 服务选择' });
    expect(within(selector).getByText('火山引擎方舟')).toBeInTheDocument();
    expect(within(selector).getByText('DeepSeek')).toBeInTheDocument();
    expect(within(selector).getByText('OpenAI')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '设为当前启用' }));
    expect(onActivate).toHaveBeenCalledWith(services[1]);

    fireEvent.click(within(selector).getByRole('button', { name: /OpenAI/ }));
    expect(onSelect).toHaveBeenCalledWith(services[2]);
  });

  it('switches Volcengine plan preset, displays isolation notice, and fills candidate model', () => {
    const services = threeServices();
    const onChange = vi.fn();
    const onTest = vi.fn();

    render(
      <AiServiceConfigurator
        draft={{
          ...createDraftFromService(services[0]),
          apiKey: 'ark-test-secret',
          testResult: {
            ok: true,
            status: 'ok',
            http_status: 200,
            preset_id: 'volcengine-ark-v3',
            supports_vision: true,
            structured_output_mode: 'json_schema',
            models_endpoint_supported: true,
            chat_endpoint_reachable: true,
            discovered_models: ['doubao-seed-2-0-lite', 'ep-custom-vision'],
            latency_ms: 84,
            vision_notice: '支持多模态视频帧输入。',
            capability_notice: '支持严格 JSON Schema。',
            message: '官方通道连通正常',
          },
        }}
        onChange={onChange}
        onClearRequest={vi.fn()}
        onSave={vi.fn()}
        onTest={onTest}
        service={services[0]}
      />,
    );

    expect(screen.getByLabelText('API Key')).toBeInTheDocument();
    expect(screen.getByText('官方通道连通正常 · 84 ms')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Coding Plan V3' }));
    expect(onChange).toHaveBeenCalledWith({
      presetId: 'volcengine-coding-v3',
      model: 'ark-code-latest',
      apiKey: 'ark-test-secret',
      error: '',
      testResult: null,
      testError: '',
    });

    fireEvent.click(screen.getByRole('button', { name: 'ep-custom-vision' }));
    expect(onChange).toHaveBeenCalledWith({
      model: 'ep-custom-vision',
      error: '',
      testResult: null,
      testError: '',
    });

    fireEvent.click(screen.getByRole('button', { name: '测试连接' }));
    expect(onTest).toHaveBeenCalledOnce();
  });
});

function threeServices(): API.AiProviderProfileResponse[] {
  return [
    {
      engine: 'volcengine',
      display_name: '火山引擎方舟',
      credential_configured: false,
      is_active: false,
      preset_id: 'volcengine-ark-v3',
      base_url: 'https://ark.cn-beijing.volces.com/api/v3',
      model: 'doubao-seed-2-0-lite',
      supports_vision: true,
      supports_models_endpoint: true,
      structured_output_mode: 'json_schema',
      presets: providerPresetsForEngine('volcengine'),
      updated_at: null,
    },
    {
      engine: 'deepseek',
      display_name: 'DeepSeek',
      credential_configured: true,
      is_active: false,
      preset_id: 'deepseek-official',
      base_url: 'https://api.deepseek.com',
      model: 'deepseek-chat',
      supports_vision: false,
      supports_models_endpoint: true,
      structured_output_mode: 'json_object',
      presets: providerPresetsForEngine('deepseek'),
      updated_at: '2026-11-10T00:00:00Z',
    },
    {
      engine: 'openai',
      display_name: 'OpenAI',
      credential_configured: false,
      is_active: false,
      preset_id: 'openai-official',
      base_url: 'https://api.openai.com/v1',
      model: 'gpt-4.1-mini',
      supports_vision: true,
      supports_models_endpoint: true,
      structured_output_mode: 'json_schema',
      presets: providerPresetsForEngine('openai'),
      updated_at: null,
    },
  ];
}
