import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, resolve } from 'node:path';
import test from 'node:test';
import { snapshot, read, repo } from './documents.mjs';

function linkErrors(root) {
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
    (file) =>
      /^workspace\/.+\.mdx?$/.test(file) && existsSync(join(root, file)),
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
        for (let count = 1; anchors.has(slug); count++)
          slug = `${base}-${count}`;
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
      if (
        anchor &&
        /\.mdx?$/.test(dest) &&
        !inspect(dest).anchors.has(anchor)
      ) {
        fail('章节锚点不存在');
      }
    }
  }

  return errors;
}

test('workspace collaboration rules and documentation links are reachable', () => {
  assert.match(read('CLAUDE.md'), /^@AGENTS\.md$/m);
  assert.ok(read('AGENTS.md').includes('content/'));
  assert.deepEqual(linkErrors(repo), []);
});

test('link checks use Git spelling, handle encoded anchors, and ignore code examples', (t) => {
  const checkout = mkdtempSync(resolve(tmpdir(), 'framefetch-links-'));
  t.after(() => rmSync(checkout, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet'], { cwd: checkout });
  mkdirSync(resolve(checkout, 'workspace/content'), { recursive: true });
  writeFileSync(
    resolve(checkout, 'README.md'),
    '# 运行\n\n## 读取 文件\n\n## 读取 文件\n\n<a id="custom"></a>\n',
  );
  const doc = resolve(checkout, 'workspace/content/index.mdx');
  const validate = (contents) => {
    writeFileSync(doc, contents);
    return linkErrors(checkout);
  };
  const good = validate(
    [
      '[说明](../../README.md#' + encodeURIComponent('读取-文件') + ')',
      '[重复标题](../../README.md#读取-文件-1)',
      '[入口]: ../../README.md#custom',
      '`[示例](missing.md)`',
      '~~~md',
      '[示例](missing.md)',
      '~~~',
    ].join('\n'),
  );
  assert.deepEqual(good, []);
  const broken = validate(
    [
      '[大小写](../../readme.md)',
      '[章节](../../README.md#unknown)',
      '[路径](../../../outside.md)',
      '[编码](%xx)',
      '[协议](file:///README.md)',
      '[缺失]: ../../removed.md',
    ].join('\n'),
  );
  assert.equal(broken.length, 6);
  for (let line = 1; line <= 6; line++)
    assert.ok(
      broken.some((error) =>
        error.startsWith('workspace/content/index.mdx:' + line + ' '),
      ),
      broken.join('\n'),
    );
});

test('a rebuild cannot remove files from the running knowledge service', () => {
  const source = mkdtempDisposableSync(
    resolve(tmpdir(), 'framefetch-fixture-'),
  );
  try {
    for (const dir of ['.next/standalone/.next', '.next/static', 'public'])
      mkdirSync(resolve(source.path, dir), { recursive: true });
    for (const path of ['.next/BUILD_ID', '.next/standalone/.next/BUILD_ID'])
      writeFileSync(resolve(source.path, path), 'first');
    const assets = [
      ['.next/standalone/server.js', 'server.js'],
      ['.next/static/site.css', '.next/static/site.css'],
      ['public/logo.svg', 'public/logo.svg'],
    ];
    for (const [file] of assets)
      writeFileSync(resolve(source.path, file), 'old');
    const app = snapshot(source.path);
    try {
      for (const [file, published] of assets) {
        writeFileSync(resolve(source.path, file), 'new');
        assert.equal(readFileSync(resolve(app.path, published), 'utf8'), 'old');
      }
    } finally {
      app.remove();
    }
    assert.equal(existsSync(app.path), false);
    writeFileSync(resolve(source.path, '.next/BUILD_ID'), 'second');
    assert.throws(() => snapshot(source.path), /build/i);
  } finally {
    source.remove();
  }
});

test('the knowledge service uses one loopback port and a non-root container user', () => {
  const port = '8130';
  const pkg = JSON.parse(read('package.json'));
  for (const command of ['dev', 'start']) {
    assert.ok(
      pkg.scripts[command].includes('--hostname 127.0.0.1 --port ' + port),
    );
  }
  assert.ok(read('app/layout.tsx').includes('http://127.0.0.1:' + port));
  assert.match(read('Dockerfile'), /^USER node$/m);
});
