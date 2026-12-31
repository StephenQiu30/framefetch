import type { Job } from './contract';

const stages = new Map([
  ['authorization', '授权'],
  ['resolve', '解析'],
  ['select', '规格选择'],
  ['download', '文件传输'],
  ['merge', '音画合并'],
  ['verify', '文件校验'],
  ['review', '许可复核'],
  ['storage', '存储回读'],
  ['execution', '任务执行'],
]);

// Only fixed text may enter a receipt. The API deliberately omits the site.
const issues = new Map<string, [string, string]>([
  [
    'runtime_unavailable',
    ['运行环境缺失', '请检查下载服务的解析组件。重新配对无法补齐本机依赖。'],
  ],
  [
    'challenge',
    [
      '平台要求验证',
      '请在原平台自行核对访问和保存条件。本次已停止，浏览器内的验证不会自动转交下载服务。',
    ],
  ],
  [
    'login_required',
    [
      '平台要求登录',
      '请在原平台查看本人可用的保存选项。无需向帧取提供账号或登录信息。',
    ],
  ],
  [
    'network_blocked',
    [
      '访问被拒',
      '请核对服务网络和原作品的访问范围。当前无法确认是否需要登录。',
    ],
  ],
  [
    'visibility_unverified',
    [
      '无法核实保存许可',
      '请查看平台的官方保存选项。能播放视频并不代表应用可以下载。',
    ],
  ],
  [
    'content_protected',
    ['作品受保护', '当前作品不允许通过此途径保存，未生成文件。'],
  ],
  [
    'ambiguous_source',
    [
      '作品不唯一',
      '请打开单条作品页，再粘贴该页地址。多附件帖子需明确目标视频。',
    ],
  ],
  [
    'identity_unavailable',
    ['单次授权失效', '请在本人设备核对连接和授权期限。原确认不会再次执行。'],
  ],
  [
    'duration_unverified',
    ['无法核实原长', '缺少独立时长依据，未开放领取。请核对作品来源。'],
  ],
  [
    'resolve_failed',
    ['未取得作品信息', '请核对作品页和公开范围。当前无法确定拒绝原因。'],
  ],
  [
    'extractor_broken',
    ['无法识别作品信息', '请核对原作品是否仍公开，解析规则可能需要更新。'],
  ],
  ['transient', ['临时请求异常', '服务暂时无法完成请求，请稍后再试。']],
  ['storage_failed', ['存储不可用', '存储暂时不可用，请稍后再试。']],
  ['expired', ['任务超时', '视频处理超时，请稍后再试。']],
  ['media_interrupted', ['媒体处理被中断', '视频处理超时或中断，请稍后再试。']],
  ['rate_limited', ['平台限流', '来源暂时限制了访问，请稍后再试。']],
  [
    'content_unavailable',
    ['作品不可用', '无法访问这条视频，请检查链接和公开范围。'],
  ],
  ['invalid_source', ['链接不可用', '请检查链接和公开范围。']],
  ['too_large', ['超过大小限制', '视频超过文件大小限制，请选择较小的文件。']],
  [
    'format_unavailable',
    ['无完整音画规格', '没有可交付的音画组合，请检查原视频。'],
  ],
  [
    'context_changed',
    ['作品或规格已变化', '请重新核对作品及规格，原选择已经失效。'],
  ],
  ['address_expired', ['文件地址失效', '视频地址已失效，请重新获取公开链接。']],
]);

const invalidFile = new Set([
  'incomplete',
  'missing_track',
  'duration_mismatch',
  'timeline_mismatch',
  'invalid_media',
  'object_mismatch',
]);

function issue(reason: string): [string, string] | undefined {
  return invalidFile.has(reason)
    ? ['完整性检查未通过', '无法确认文件完整性，未开放领取。']
    : issues.get(reason);
}

export function recovery(job: Job) {
  if (job.status !== 'failed') return null;
  const first = Array.isArray(job.failures)
    ? job.failures.find(
        (entry) => stages.has(entry?.stage) && issue(entry?.reason),
      )
    : undefined;
  const final = issue(job.error ?? '');
  const cause = first
    ? '首次失败 · ' + stages.get(first.stage) + ' · ' + issue(first.reason)?.[0]
    : undefined;
  return {
    cause,
    message: final
      ? (first?.reason === job.error ? '' : final[0] + '。') + final[1]
      : '请确认视频公开可访问，并检查链接是否指向单条视频。',
  };
}
