import { expect, test } from 'vitest';
import { recovery } from '@/features/downloads/recovery';
import type { Job } from '@/features/downloads/contract';

const job: Job = {
  id: '38695486-0955-4cc1-b402-9b29b53f4ab3',
  status: 'failed',
  error: 'challenge',
  failures: [
    { stage: 'resolve', reason: 'transient' },
    { stage: 'resolve', reason: 'challenge' },
  ],
};

test('用第一次有效失败解释起因，用末次处置说明下一步', () => {
  const info = recovery(job);
  expect(info?.cause).toBe('首次失败 · 解析 · 临时请求异常');
  expect(info?.message).toContain('平台要求验证');
  expect(info?.message).not.toMatch(/YouTube|抖音|请稍后再试/);
  for (const status of ['queued', 'running', 'completed'] as const)
    expect(recovery({ ...job, status })).toBeNull();
});

test.each([
  ['runtime_unavailable', '运行环境缺失'],
  ['network_blocked', '访问被拒'],
  ['login_required', '平台要求登录'],
  ['visibility_unverified', '无法核实保存许可'],
  ['content_protected', '作品受保护'],
  ['object_mismatch', '完整性检查未通过'],
])('按回执解释 %s，不依赖当前标签页', (error, label) => {
  const info = recovery({
    ...job,
    error,
    failures: [{ stage: 'resolve', reason: error }],
  });
  expect(info?.cause).toContain(label);
  expect(info?.message).not.toMatch(/YouTube|抖音|X 账号/);
});

test('异常回执不回显原文，未知原因不要求用户登录', () => {
  const marker = 'sentinel://private';
  const info = recovery({
    ...job,
    error: marker,
    failures: [
      { stage: marker, reason: 'challenge' },
      { stage: 'review', reason: marker },
      { stage: 'verify', reason: 'missing_track' },
    ],
  });
  expect(info?.cause).toContain('文件校验');
  expect(JSON.stringify(info)).not.toMatch(/sentinel|登录/);
});
