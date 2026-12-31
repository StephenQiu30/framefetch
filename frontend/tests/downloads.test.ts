import { expect, test } from 'vitest';
import {
  jobPattern,
  publicLink,
  pastedLink,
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

test('手机分享文案只提取边界明确的单条链接，保留附件、分集和查询参数', () => {
  for (const url of [
    'https://youtu.be/A12345678_-?si=example',
    'https://v.douyin.com/AbC-1_/',
    'https://x.com/user/status/123/video/2',
    'https://www.bilibili.com/video/BV1Nx411v76c/?p=2',
    'https://example.org/100%25',
  ]) {
    expect(pastedLink(url)).toBe(url);
    expect(pastedLink('复制后打开\n「' + url + '」\n分享')).toBe(url);
    expect(pastedLink('7.02 分享 ' + url + ' 复制链接')).toBe(url);
  }
});

test('遇到第二个目标、可疑参数、边界不清或超长原文时不提取', () => {
  const url = 'https://example.org/work';
  for (const input of [
    '',
    '没有链接',
    url + '\n' + url,
    'ftp://a.org ' + url,
    'javascript:alert(1) ' + url,
    url + '，点击',
    '文字' + url,
    '「' + url,
    url + '」',
    url + '?redirect=https%3A%2F%2Fx.com',
    url + '?redirect=%2F%2Fexample.com%2Ftwo',
    url + '?redirect=blob%3Ahistory',
    url + '?redirect=https%25253A%25252F%25252Fexample.net',
    'https://@example.org/',
    'https:///empty.org/',
    url + '#route?token=example',
    url + '?%2574oken=example',
    url + '?X-Amz-Signature=example',
    url + '\u200b',
    url + ' '.repeat(4096) + url,
    'x'.repeat(4096) + ' ' + url,
    'https://name:pass@example.org/',
    'https://example.org:8080/',
  ])
    expect(pastedLink(input)).toBeNull();
});
