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
import { entries, read, repo, workspace } from './documents.mjs';

const resolver = read('content/03-链接解析/design/01-解析引擎设计.md');
const runtime = read('content/07-AI分析/design/02-分析Harness设计.md');
const skills = read('content/07-AI分析/design/03-内置Skill与报告设计.md');

function section(body, heading) {
  const value = body.split('## ' + heading + '\n')[1]?.split('\n## ')[0];
  assert.ok(value, 'missing section ' + heading);
  return value;
}

function sameMembers(actual, expected, count, label) {
  assert.equal(expected.length, count, label + ' source count has changed');
  assert.deepEqual(actual.toSorted(), expected.toSorted(), label);
}

const captures = (s, pattern) => [...s.matchAll(pattern)].map((m) => m[1]);
const codeNames = (s) => captures(s, /`([a-z][a-z_]+)`/g);

test('only the approved failure classes and execution context fields are documented', () => {
  const types = read('../backend/app/services/provider_types.py');
  const context = types
    .split('class ExecutionContext:')[1]
    .split('    def ')[0];
  const fields = captures(context, /^    ([a-z][a-z_]+): /gm);
  const failures = read('../backend/app/services/provider_failures.py')
    .split('class FailureClass(StrEnum):')[1]
    .split('\nclass ')[0];
  const classes = captures(failures, /^    [A-Z_]+ = "([a-z_]+)"/gm);
  sameMembers(
    codeNames(section(resolver, '8. 失败分类')),
    classes,
    13,
    'FailureClass',
  );
  sameMembers(
    codeNames(section(resolver, '9. 执行上下文')),
    fields,
    12,
    'ExecutionContext',
  );
  assert.throws(
    () => sameMembers([...fields, 'other'], fields, 12, 'unexpected field'),
    /unexpected field/,
  );
});

test('registered read-only model tools match the documented permission surface', () => {
  const names = ['media_tools.py', 'skill_resources.py'].flatMap((file) =>
    captures(
      read('../backend/app/integrations/ai_api/' + file),
      /"name": "([a-z_]+)"/g,
    ),
  );
  const table = captures(
    section(runtime, '3. 工具与回执'),
    /^\| `([a-z_]+)` \|/gm,
  );
  sameMembers(table, names, 4, 'analysis tools');
});

test('all built-in Skill names, display order, input types and result contracts match SKILL.md', () => {
  const dir = '../backend/app/services/analysis/skills';
  const definitions = [];
  for (const entry of entries(dir)) {
    const file = dir + '/' + entry.name + '/SKILL.md';
    if (!entry.isDirectory() || !existsSync(resolve(workspace, file))) continue;
    const front = read(file).split(/^---\s*$/m)[1];
    assert.ok(front, file);
    const fields = Object.fromEntries(
      [...front.matchAll(/^ *(name|framefetch-server-[\w-]+): (.+)$/gm)].map(
        ([, k, v]) => [k, v.replace(/^"|"$/g, '')],
      ),
    );
    assert.equal(fields.name, entry.name, file);
    const value = (field) => fields['framefetch-server-' + field];
    definitions.push({
      order: Number(value('order')),
      row: [
        fields.name,
        value('display-name'),
        value('input-kinds'),
        value('output-contract'),
      ],
    });
  }
  const rows = [
    ...section(skills, '1. 方法目录').matchAll(
      /^\| `([a-z-]+)` \| ([^|]+) \| ([^|]+) \| ([^|]+) \|/gm,
    ),
  ].map((match) => match.slice(1));
  assert.ok(definitions.length > 0);
  assert.deepEqual(
    rows,
    definitions
      .sort((a, b) => a.order - b.order || a.row[0].localeCompare(b.row[0]))
      .map((d) => d.row),
  );
});

test('protocol owners and service-specific collaboration entry points remain reachable', () => {
  for (const dir of [
    '../',
    '../backend/',
    '../agent/',
    '../frontend/',
    '../extension/',
    './',
  ]) {
    assert.match(read(dir + 'CLAUDE.md'), /^@AGENTS\.md$/m, dir);
    assert.ok(read(dir + 'AGENTS.md').includes('content/'), dir);
  }
  assert.match(read('PROJECT.md'), /<a id="agent-protocol-standards">/);
  assert.match(
    read('../frontend/src/lib/site.ts'),
    /\/workspace\/content\/index\.mdx/,
  );
  assert.doesNotMatch(read('../AGENTS.md'), /docs\/(?:design|plan|prd)\//);
  execFileSync(process.execPath, ['backend/scripts/check_docs.mjs'], {
    cwd: repo,
    stdio: 'inherit',
  });
});

test('link checks use Git spelling, handle encoded anchors, and ignore code examples', (t) => {
  const checkout = mkdtempSync(resolve(tmpdir(), 'framefetch-links-'));
  t.after(() => rmSync(checkout, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet'], { cwd: checkout });
  const script = 'backend/scripts/check_docs.mjs';
  mkdirSync(resolve(checkout, 'backend/scripts'), { recursive: true });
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

test('documented Kafka routing and dead-letter replays match the service allowlists', () => {
  function mapping(path, name) {
    const block = read(path)
      .split(name + ' = {')[1]
      ?.split('}')[0];
    assert.ok(block, name + ' is missing');
    return Array.from(
      block.matchAll(/"([^"]+)":\s*"([^"]+)"/g),
      ([, key, value]) => key + ' -> ' + value,
    );
  }
  const table = (page) =>
    Array.from(
      read(page).matchAll(/\| `([a-z.-]+)` \| `([a-z.-]+)` \|/g),
      ([, key, value]) => key + ' -> ' + value,
    );
  sameMembers(
    table('content/08-工作流编排/design/01-任务调度与恢复设计.md'),
    mapping('../backend/app/integrations/messaging/kafka.py', 'TOPICS'),
    8,
    'event topics',
  );
  sameMembers(
    table('content/11-运维与治理/06-Kafka连接与回退.md'),
    mapping('../backend/app/workers/dlq/service.py', 'ALLOWED_EVENTS'),
    3,
    'permitted replays',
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

test('the knowledge service uses one loopback port and shares no business runtime', () => {
  const service = read('../docker-compose.yml')
    .split(/^  workspace:\s*$/m)[1]
    ?.split(/^  [\w-]+:\s*$/m)[0];
  assert.ok(service);
  const port = /127\.0\.0\.1:(\d+):3000/.exec(service)?.[1];
  assert.ok(port);
  const pkg = JSON.parse(read('package.json'));
  for (const command of ['dev', 'start']) {
    assert.ok(
      pkg.scripts[command].includes('--hostname 127.0.0.1 --port ' + port),
    );
  }
  assert.ok(read('app/layout.tsx').includes('http://127.0.0.1:' + port));
  assert.doesNotMatch(
    service,
    /^\s+(?:depends_on|environment|env_file|volumes):/m,
  );
  assert.match(service, /127\.0\.0\.1:3000\/docs/);
  assert.match(read('Dockerfile'), /^USER node$/m);
});
