// No network or extension APIs. Return only what may appear in the popup.
const sites = new Map([
  ...['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'].map(
    (host) => [host, 'YouTube'],
  ),
  ...['douyin.com', 'www.douyin.com', 'm.douyin.com', 'v.douyin.com'].map(
    (host) => [host, '抖音'],
  ),
  ...[
    'x.com',
    'www.x.com',
    'mobile.x.com',
    'twitter.com',
    'www.twitter.com',
    'mobile.twitter.com',
    'm.twitter.com',
    't.co',
  ].map((host) => [host, 'X']),
]);

export const actions = {
  YouTube: {
    hint: '如果是你上传的视频，在 YouTube Studio 的「内容」中核对作品，再从菜单选择「下载」。离线播放无法提供 MP4 文件。',
    label: '打开 YouTube Studio',
    url: 'https://studio.youtube.com/',
  },
  抖音: {
    hint: '在抖音客户端核对这条作品。有权保存且分享菜单提供「保存至相册」时，请由本人操作。没有保存入口时请使用自有原件。',
  },
  X: {
    hint: '请在原帖中核对附件和下载菜单。订阅资格与作者设置会影响保存，附件位置不能证明文件归属。',
    label: '查看 X 官方下载说明',
    url: 'https://help.x.com/en/using-x/x-videos',
  },
};

function youtubeId({ hostname, pathname, searchParams }) {
  if (searchParams.has('list')) return null;
  const ids = searchParams.getAll('v');
  if (hostname !== 'youtu.be' && pathname === '/watch') {
    return ids.length === 1 && /^[\w-]{11}$/.test(ids[0]) ? ids[0] : null;
  }
  if (ids.length) return null;
  const pattern =
    hostname === 'youtu.be'
      ? /^\/([\w-]{11})\/?$/
      : /^\/shorts\/([\w-]{11})\/?$/;
  return pattern.exec(pathname)?.[1];
}

export function identify(text) {
  if (typeof text !== 'string' || text.length > 4096 || /[\s\\]/.test(text))
    return null;
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const { hostname, origin, pathname, searchParams } = url;
  const platform = sites.get(hostname);
  if (
    !platform ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port
  )
    return null;
  // Unknown query fields cannot change a target or bring credentials along.
  if (
    (url.hash && !/^#t=[\dhms]+$/.test(url.hash)) ||
    [...searchParams.keys()].some(
      (key) =>
        !(key === 'v' && platform === 'YouTube') &&
        !/^(si|t|start|feature|s|source|lang|share_app_id|utm_\w+)$/.test(key),
    )
  )
    return { platform };

  if (platform === 'YouTube') {
    const work = youtubeId(url);
    if (work) {
      const link =
        origin + pathname + (pathname === '/watch' ? '?v=' + work : '');
      return { platform, origin, work, link };
    }
  } else if (platform === '抖音' && hostname !== 'v.douyin.com') {
    const work = /^\/video\/([1-9]\d{0,19})\/?$/.exec(pathname)?.[1];
    if (work) return { platform, origin, work, link: origin + pathname };
  } else if (platform === 'X' && hostname !== 't.co') {
    const post =
      /^\/(?:[a-zA-Z0-9_]{1,15}|i\/web)\/status\/([1-9]\d{0,19})(?:\/video\/([1-9]\d{0,2}))?\/?$/.exec(
        pathname,
      );
    if (post) return { platform, origin, work: post[1], position: post[2] };
  }
  return { platform };
}

export function sameWork(first, current) {
  return Boolean(
    first?.work &&
    current?.work &&
    Number.isInteger(first.id) &&
    Number.isInteger(first.windowId) &&
    first.id === current.id &&
    first.windowId === current.windowId &&
    first.platform === current.platform &&
    first.origin === current.origin &&
    first.work === current.work &&
    first.position === current.position &&
    first.link === current.link,
  );
}
