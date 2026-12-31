import { expect, test } from 'vitest';
import {
  jobPattern,
  publicLink,
  validFile,
} from '@/features/downloads/contract';

test('链接只接受单条 HTTP(S) 地址，公开范围仍由服务校验', () => {
  expect(publicLink('https://example.org/路径?clip=1#start')).toBe(true);
  expect(publicLink('http://example.org/clip')).toBe(true);
  for (const value of [
    '',
    'file:///tmp/video',
    'https://',
    'https://name:pass@example.org',
    'https://example.org/a https://example.org/b',
    'https://example.org/' + 'a'.repeat(4096),
  ])
    expect(publicLink(value)).toBe(false);
});

test('查询只允许完整编号，路径段和参数不能拼入接口', () => {
  const id = '38695486-0955-4cc1-b402-9b29b53f4ab3';
  expect(jobPattern.test(id.toUpperCase())).toBe(true);
  for (const value of [
    '',
    id.slice(1),
    id + '/file',
    id + '?clip=abc',
    '../' + id,
  ])
    expect(jobPattern.test(value)).toBe(false);
});

test('领取前验证文件大小、画面尺寸、时长和完整摘要', () => {
  const sample = {
    size: 1001,
    width: 1280,
    height: 720,
    duration: 2.3,
    sha256: '12aF'.repeat(16),
  };
  expect(validFile(sample)).toBe(true);
  expect(validFile(null)).toBe(false);
  for (const fields of [
    { size: 0 },
    { size: 9.9 },
    { height: -1 },
    { width: Number.NaN },
    { width: 0.5 },
    { duration: Number.POSITIVE_INFINITY },
    { duration: 0 },
    { sha256: 'abc' },
    { sha256: 'x'.repeat(64) },
  ])
    expect(validFile({ ...sample, ...fields })).toBe(false);
});
