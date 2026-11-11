import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { providerPresetsForEngine } from '@/components/admin/admin-ai-providers/model';
import { AdminAiProvidersView } from '@/components/admin/admin-ai-providers-view';

const runtime = vi.hoisted(() => ({
  activate: vi.fn(),
  configure: vi.fn(),
  delete: vi.fn(),
  list: vi.fn(),
  test: vi.fn(),
}));

describe('administrator AI service mutations', () => {
  beforeEach(() => {
    for (const mock of Object.values(runtime)) mock.mockReset();
    runtime.list.mockResolvedValue({
      agent_available: true,
      items: threeServices(),
    });
    runtime.configure.mockResolvedValue(threeServices()[1]);
    runtime.activate.mockResolvedValue(threeServices()[1]);
    runtime.delete.mockResolvedValue(undefined);
    runtime.test.mockResolvedValue({
      ok: true,
      status: 'ok',
      http_status: 200,
      preset_id: 'deepseek-official',
      supports_vision: false,
      structured_output_mode: 'json_object',
      models_endpoint_supported: true,
      chat_endpoint_reachable: true,
      discovered_models: ['deepseek-chat', 'deepseek-reasoner'],
      latency_ms: 48,
      vision_notice: '仅支持文本文档类 Skill。',
      capability_notice: '支持 json_object 结构化输出。',
      message: '连接成功。',
    });
  });

  it('allows selecting a service, testing API key, and saving in one step', async () => {
    render(<AdminAiProvidersView />);

    fireEvent.click(await screen.findByRole('button', { name: /DeepSeek/ }));
    fireEvent.change(screen.getByLabelText('API Key'), {
      target: { value: 'sk-deepseek-demo' },
    });

    fireEvent.click(screen.getByRole('button', { name: '测试连接' }));
    await waitFor(() =>
      expect(runtime.test).toHaveBeenCalledWith({
        engine: 'deepseek',
        preset_id: 'deepseek-official',
        model: 'deepseek-chat',
        api_key: 'sk-deepseek-demo',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: '保存并启用' }));
    await waitFor(() =>
      expect(runtime.configure).toHaveBeenCalledWith(
        { engine: 'deepseek' },
        {
          preset_id: 'deepseek-official',
          model: 'deepseek-chat',
          api_key: 'sk-deepseek-demo',
          activate: true,
        },
      ),
    );
  });

  it('activates a configured inactive service and clears saved service after confirmation', async () => {
    const items = threeServices();
    items[1] = {
      ...items[1],
      credential_configured: true,
      is_active: false,
    };
    runtime.list.mockResolvedValue({
      agent_available: true,
      items,
    });

    render(<AdminAiProvidersView />);

    fireEvent.click(
      await screen.findByRole('button', { name: '设为当前启用' }),
    );
    await waitFor(() =>
      expect(runtime.activate).toHaveBeenCalledWith({ engine: 'deepseek' }),
    );

    fireEvent.click(screen.getByRole('button', { name: /DeepSeek/ }));
    fireEvent.click(screen.getByRole('button', { name: '清除配置' }));
    const confirmBtn = await screen.findByRole('button', { name: '确认清除' });
    fireEvent.click(confirmBtn);
    await waitFor(() =>
      expect(runtime.delete).toHaveBeenCalledWith({ engine: 'deepseek' }),
    );
  });
});

function threeServices(): API.AiProviderProfileResponse[] {
  return [
    {
      engine: 'volcengine',
      display_name: '火山引擎方舟',
      credential_configured: true,
      is_active: true,
      preset_id: 'volcengine-ark-v3',
      base_url: 'https://ark.cn-beijing.volces.com/api/v3',
      model: 'doubao-seed-2-0-lite',
      supports_vision: true,
      supports_models_endpoint: true,
      structured_output_mode: 'json_schema',
      presets: providerPresetsForEngine('volcengine'),
      updated_at: '2026-11-10T00:00:00Z',
    },
    {
      engine: 'deepseek',
      display_name: 'DeepSeek',
      credential_configured: false,
      is_active: false,
      preset_id: 'deepseek-official',
      base_url: 'https://api.deepseek.com',
      model: 'deepseek-chat',
      supports_vision: false,
      supports_models_endpoint: true,
      structured_output_mode: 'json_object',
      presets: providerPresetsForEngine('deepseek'),
      updated_at: null,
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

vi.mock('@/api/admin', async (original) => ({
  ...(await original<typeof import('@/api/admin')>()),
  activateAiProviderProfile: runtime.activate,
  configureAiProvider: runtime.configure,
  deleteAiProviderProfile: runtime.delete,
  listAiProviderProfiles: runtime.list,
  testAiProviderConnection: runtime.test,
}));

vi.mock('@/lib/request-error', async (original) => ({
  ...(await original<typeof import('@/lib/request-error')>()),
  displayError: (reason: unknown) =>
    reason instanceof Error ? reason.message : '请求失败',
}));
