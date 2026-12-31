// Run from any directory in a full checkout. No installed workspace packages needed.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const paths = new Set(
  execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    },
  )
    .split('\0')
    .filter(Boolean),
);
const documents = [...paths].filter(
  (file) => /^workspace\/.+\.mdx?$/.test(file) && existsSync(join(root, file)),
);
const errors = [];
const cache = new Map();

function inspect(file) {
  if (cache.has(file)) return cache.get(file);
  const lines = readFileSync(join(root, file), 'utf8').split(/\r?\n/);
  const anchors = new Set();
  const links = [];
  let fence;
  for (const [index, line] of lines.entries()) {
    const delimiter = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (delimiter?.startsWith(fence)) fence = undefined;
      continue;
    }
    if (delimiter) {
      fence = delimiter;
      continue;
    }
    const heading = line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/);
    if (heading) {
      const base = heading[1]
        .replace(/<[^>]+>/g, '')
        .replace(/\[([^\]]*)\]\([^)]+\)/g, '$1')
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s_-]/gu, '')
        .replace(/\s/g, '-');
      let slug = base;
      for (let count = 1; anchors.has(slug); count++) slug = `${base}-${count}`;
      anchors.add(slug);
    }
    const prose = line.replace(/(`+).*?\1/g, '');
    for (const [, id] of prose.matchAll(/<[^>]*\bid=["']([^"']+)["']/g))
      anchors.add(id);
    for (const [, href, reference] of prose.matchAll(
      /\]\(<?([^\s)>]+)>?(?:\s+["'][^"']*["'])?\)|^\s*\[[^\]]+\]:\s*<?([^\s>]+)>?/g,
    )) {
      links.push([index + 1, href ?? reference]);
    }
  }
  const result = { anchors, links };
  cache.set(file, result);
  return result;
}

for (const file of documents) {
  for (const [line, target] of inspect(file).links) {
    if (/^(?:https?:|mailto:|tel:)/i.test(target)) continue;
    const fail = (why) => errors.push(`${file}:${line} ${target} — ${why}`);
    if (/^[a-z][a-z0-9+.-]*:|^\/\/|\\/i.test(target)) {
      fail('请使用仓库相对路径或明确的外部链接');
      continue;
    }
    let raw, anchor;
    try {
      const [path, fragment = ''] = target.split('#');
      raw = decodeURIComponent(path.split('?')[0]);
      anchor = decodeURIComponent(fragment);
    } catch {
      fail('无效的 URL 编码');
      continue;
    }
    const dest = !raw
      ? file
      : raw.startsWith('/')
        ? posix.join('workspace/public', raw)
        : posix.join(posix.dirname(file), raw);
    // Git spelling is authoritative even on a case-insensitive filesystem.
    if (!paths.has(dest) || !existsSync(join(root, dest))) {
      fail('目标不在当前仓库，或文件名大小写不匹配');
      continue;
    }
    if (anchor && /\.mdx?$/.test(dest) && !inspect(dest).anchors.has(anchor)) {
      fail('章节锚点不存在');
    }
  }
}

for (const error of errors) console.error(error);
console.log(
  errors.length
    ? `文档检查失败，共 ${errors.length} 项`
    : `文档检查通过，共 ${documents.length} 份`,
);
process.exitCode = errors.length ? 1 : 0;
