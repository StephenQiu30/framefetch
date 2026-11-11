import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OFFICIAL_PROVIDER_PRESET_DEFAULTS } from '@/components/admin/admin-ai-providers/model';
import { AdminAiProvidersView } from '@/components/admin/admin-ai-providers-view';

const runtime = vi.hoisted(() => ({
  activate: vi.fn(),
  clearFallback: vi.fn(),
  create: vi.fn(),
  delete: vi.fn(),
  list: vi.fn(),
  presets: vi.fn(),
  setFallback: vi.fn(),
  test: vi.fn(),
  update: vi.fn(),
}));

describe('administrator AI Provider mutations', () => {
  beforeEach(() => {
    for (const mock of Object.values(runtime)) mock.mockReset();
    runtime.presets.mockResolvedValue({
      items: [...OFFICIAL_PROVIDER_PRESET_DEFAULTS],
    });
    runtime.list.mockResolvedValue({
      agent_available: true,
      items: [volcenginePrimary(), openAiBackup()],
    });
    runtime.update.mockResolvedValue(volcenginePrimary());
    runtime.create.mockResolvedValue(openAiBackup());
    runtime.setFallback.mockResolvedValue({
      ...openAiBackup(),
      is_fallback: true,
    });
    runtime.clearFallback.mockResolvedValue(openAiBackup());
    runtime.test.mockResolvedValue({
      ok: true,
      status: 'ok',
      http_status: 200,
      preset_id: 'volcengine-ark-v3',
      supports_vision: true,
      structured_output_mode: 'json_schema',
      models_endpoint_supported: true,
      chat_endpoint_reachable: true,
      discovered_models: ['doubao-seed-2-0-lite'],
      latency_ms: 88,
      vision_notice: '支持多模态视频分析',
      capability_notice: '支持 json_schema 结构化输出',
      message: '连接验证成功',
    });
  });

  it('restores keyboard focus after dismissing the editor', async () => {
    render(<AdminAiProvidersView />);
    const trigger = await screen.findByRole('button', {
      name: '编辑 火山引擎主线路',
    });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('tests connection and updates an existing official provider', async () => {
    render(<AdminAiProvidersView />);

    fireEvent.click(
      await screen.findByRole('button', { name: '编辑 火山引擎主线路' }),
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('显示名称'), {
      target: { value: '火山引擎方舟 V3' },
    });
    fireEvent.change(within(dialog).getByLabelText('模型'), {
      target: { value: 'ep-20260401-custom' },
    });

    fireEvent.click(within(dialog).getByRole('button', { name: '测试连接' }));
    await waitFor(() =>
      expect(runtime.test).toHaveBeenCalledWith({
        provider_key: 'volcengine-main',
        engine: 'volcengine',
        auth_mode: 'api_key',
        base_url: 'https://ark.cn-beijing.volces.com/api/v3',
        model: 'ep-20260401-custom',
      }),
    );

    fireEvent.click(within(dialog).getByRole('button', { name: '保存配置' }));
    await waitFor(() =>
      expect(runtime.update).toHaveBeenCalledWith(
        { provider_key: 'volcengine-main' },
        {
          display_name: '火山引擎方舟 V3',
          engine: 'volcengine',
          auth_mode: 'api_key',
          base_url: 'https://ark.cn-beijing.volces.com/api/v3',
          model: 'ep-20260401-custom',
        },
      ),
    );
    expect(runtime.delete).not.toHaveBeenCalled();
  });

  it('sets a secondary profile as fallback route', async () => {
    render(<AdminAiProvidersView />);
    const setFallbackBtn = await screen.findByRole('button', {
      name: '设为备用',
    });
    fireEvent.click(setFallbackBtn);

    await waitFor(() =>
      expect(runtime.setFallback).toHaveBeenCalledWith({
        provider_key: 'openai-backup',
      }),
    );
  });
});

function volcenginePrimary(): API.AiProviderProfileResponse {
  return {
    auth_mode: 'api_key',
    base_url: 'https://ark.cn-beijing.volces.com/api/v3',
    created_at: '2026-11-10T00:00:00Z',
    credential_configured: true,
    display_name: '火山引擎主线路',
    engine: 'volcengine',
    is_active: true,
    is_fallback: false,
    key: 'volcengine-main',
    model: 'doubao-seed-2-0-lite',
    preset_id: 'volcengine-ark-v3',
    structured_output_mode: 'json_schema',
    supports_models_endpoint: true,
    supports_vision: true,
    updated_at: '2026-11-10T00:00:00Z',
  };
}

function openAiBackup(): API.AiProviderProfileResponse {
  return {
    auth_mode: 'api_key',
    base_url: 'https://api.openai.com/v1',
    created_at: '2026-11-10T00:00:00Z',
    credential_configured: true,
    display_name: 'OpenAI 官方备用',
    engine: 'openai',
    is_active: false,
    is_fallback: false,
    key: 'openai-backup',
    model: 'gpt-4.1-mini',
    preset_id: 'openai-official',
    structured_output_mode: 'json_schema',
    supports_models_endpoint: true,
    supports_vision: true,
    updated_at: '2026-11-10T00:00:00Z',
  };
}

vi.mock('@/api/admin', async (original) => ({
  ...(await original<typeof import('@/api/admin')>()),
  activateAiProviderProfile: runtime.activate,
  clearFallbackAiProviderProfile: runtime.clearFallback,
  createAiProviderProfile: runtime.create,
  deleteAiProviderProfile: runtime.delete,
  listAiProviderPresets: runtime.presets,
  listAiProviderProfiles: runtime.list,
  setFallbackAiProviderProfile: runtime.setFallback,
  testAiProviderConnection: runtime.test,
  updateAiProviderProfile: runtime.update,
}));
vi.mock('@/lib/request-error', async (original) => ({
  ...(await original<typeof import('@/lib/request-error')>()),
  displayError: (reason: unknown) =>
    reason instanceof Error ? reason.message : '请求失败',
}));
