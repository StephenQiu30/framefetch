import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { snapshot } from '../scripts/serve.mjs';
import { read, repo } from './documents.mjs';

test('workspace collaboration rules and documentation links are reachable', () => {
  assert.match(read('CLAUDE.md'), /^@AGENTS\.md$/m);
  assert.ok(read('AGENTS.md').includes('content/'));
  execFileSync(process.execPath, ['workspace/scripts/check_docs.mjs'], {
    cwd: repo,
    stdio: 'inherit',
  });
});

test('link checks use Git spelling, handle encoded anchors, and ignore code examples', (t) => {
  const checkout = mkdtempSync(resolve(tmpdir(), 'framefetch-links-'));
  t.after(() => rmSync(checkout, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet'], { cwd: checkout });
  const script = 'workspace/scripts/check_docs.mjs';
  mkdirSync(resolve(checkout, 'workspace/scripts'), { recursive: true });
  mkdirSync(resolve(checkout, 'workspace/content'), { recursive: true });
  copyFileSync(resolve(repo, script), resolve(checkout, script));
  writeFileSync(
    resolve(checkout, 'README.md'),
    '# 运行\n\n## 读取 文件\n\n## 读取 文件\n\n<a id="custom"></a>\n',
  );
  const doc = resolve(checkout, 'workspace/content/index.mdx');
  const validate = (contents) => {
    writeFileSync(doc, contents);
    return spawnSync(process.execPath, [resolve(checkout, script)], {
      cwd: resolve(checkout, 'workspace'),
      encoding: 'utf8',
    });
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
  assert.equal(good.status, 0, good.stderr);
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
  assert.equal(broken.status, 1);
  for (let line = 1; line <= 6; line++)
    assert.ok(
      broken.stderr.includes('workspace/content/index.mdx:' + line + ' '),
      broken.stderr,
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
