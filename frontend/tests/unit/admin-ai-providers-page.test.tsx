import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AiProviderEditor } from '@/components/admin/admin-ai-providers/ai-provider-editor';
import { AiProviderScreen } from '@/components/admin/admin-ai-providers/ai-provider-screen';
import { EMPTY_AI_PROVIDER_EDITOR } from '@/components/admin/admin-ai-providers/model';

describe('administrator AI Provider screen', () => {
  it('provides a first-configuration empty state', () => {
    const onCreate = vi.fn();
    render(
      <AiProviderScreen
        agentAvailable
        error=""
        items={[]}
        loading={false}
        onActivate={vi.fn()}
        onCreate={onCreate}
        onDelete={vi.fn()}
        onEdit={vi.fn()}
        onRetry={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('heading', { name: '还没有 AI 服务配置' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '新增第一个 AI 服务' }));
    expect(onCreate).toHaveBeenCalledOnce();
  });

  it('displays containerized worker status, primary route, and fallback failover', () => {
    const onActivate = vi.fn();
    const onClearFallback = vi.fn();
    render(
      <AiProviderScreen
        agentAvailable={false}
        error=""
        items={[volcenginePrimary(), deepSeekFallback()]}
        loading={false}
        onActivate={onActivate}
        onClearFallback={onClearFallback}
        onCreate={vi.fn()}
        onDelete={vi.fn()}
        onEdit={vi.fn()}
        onRetry={vi.fn()}
        onSetFallback={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('heading', { level: 1, name: 'AI 服务' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Worker 离线')).toBeInTheDocument();
    expect(
      screen.getByText('容器 Worker (analysis-worker)'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        '自动切换备用：DeepSeek 文本备用（DeepSeek 官方 · deepseek-chat）',
      ),
    ).toBeInTheDocument();
    expect(
      within(
        screen.getByRole('table', { name: 'AI Provider 配置列表' }),
      ).getByText('doubao-seed-2-0-lite'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '删除 火山引擎主线路' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: '删除 DeepSeek 文本备用' }),
    ).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '取消备用' }));
    expect(onClearFallback).toHaveBeenCalledWith(deepSeekFallback());
    fireEvent.click(screen.getByRole('button', { name: '启用' }));
    expect(onActivate).toHaveBeenCalledWith(deepSeekFallback());
  });

  it('switches Volcengine official endpoints and displays key isolation warning', () => {
    const onChange = vi.fn();
    render(
      <AiProviderEditor
        editor={{
          ...EMPTY_AI_PROVIDER_EDITOR,
          mode: 'create',
          key: 'volcengine-coding',
          displayName: '方舟 Coding',
        }}
        onChange={onChange}
        onClose={vi.fn()}
        onSave={vi.fn()}
        onTest={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Coding Plan V3' }));
    expect(onChange).toHaveBeenCalledWith({
      baseUrl: 'https://ark.cn-beijing.volces.com/api/coding/v3',
      model: 'ark-code-latest',
      apiKey: '',
      credentialConfigured: false,
      testResult: null,
      testError: '',
    });
    expect(
      screen.getByText(/禁止与 Coding Plan \/ Agent Plan 套餐密钥混用/),
    ).toBeInTheDocument();
  });

  it('keeps DeepSeek model editable with explicit text-only capability hint and shows probe feedback', () => {
    const onChange = vi.fn();
    const onTest = vi.fn();
    render(
      <AiProviderEditor
        editor={{
          ...EMPTY_AI_PROVIDER_EDITOR,
          apiKey: 'sk-test-secret',
          baseUrl: 'https://api.deepseek.com',
          credentialConfigured: true,
          displayName: 'DeepSeek 主线路',
          engine: 'deepseek',
          key: 'deepseek-main',
          mode: 'edit',
          model: 'deepseek-chat',
          testResult: {
            ok: true,
            status: 'ok',
            http_status: 200,
            preset_id: 'deepseek-official',
            supports_vision: false,
            structured_output_mode: 'json_object',
            models_endpoint_supported: true,
            chat_endpoint_reachable: true,
            discovered_models: ['deepseek-chat', 'deepseek-reasoner'],
            latency_ms: 142,
            vision_notice: '仅支持剧本与文档 Skill。',
            capability_notice: '已验证 json_object 结构化输出。',
            message: '官方通道连通正常',
          },
        }}
        onChange={onChange}
        onClose={vi.fn()}
        onSave={vi.fn()}
        onTest={onTest}
      />,
    );

    expect(screen.getByLabelText('模型')).toBeEnabled();
    expect(
      screen.getByText('纯文本模型（仅支持剧本与文档 Skill）'),
    ).toBeInTheDocument();
    expect(screen.getByText('官方通道连通正常 · 142 ms')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '测试连接' }));
    expect(onTest).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: 'deepseek-reasoner' }));
    expect(onChange).toHaveBeenCalledWith({ model: 'deepseek-reasoner' });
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

function deepSeekFallback(): API.AiProviderProfileResponse {
  return {
    auth_mode: 'api_key',
    base_url: 'https://api.deepseek.com',
    created_at: '2026-11-10T00:00:00Z',
    credential_configured: true,
    display_name: 'DeepSeek 文本备用',
    engine: 'deepseek',
    is_active: false,
    is_fallback: true,
    key: 'deepseek-backup',
    model: 'deepseek-chat',
    preset_id: 'deepseek-official',
    structured_output_mode: 'json_object',
    supports_models_endpoint: true,
    supports_vision: false,
    updated_at: '2026-11-10T00:00:00Z',
  };
}
