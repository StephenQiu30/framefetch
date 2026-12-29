import assert from 'node:assert/strict';
import { posix } from 'node:path';
import test from 'node:test';
import { resolveMarkdownLinks } from '../lib/markdown-links.ts';
import { documents, entries, read } from './documents.mjs';

const pages = documents();
const files = new Map(pages.map((p) => [p.file, p]));
const stages = ['requirement', 'design', 'prd', 'plan'];
const suffix = {
  requirement: '需求',
  design: '设计',
  prd: '',
  plan: '实施计划',
};
const index = files.get('content/index.mdx');
const groups = [...index.body.matchAll(/^## (\d{2}) · (.+)$/gm)];

test('model links preserve Markdown titles, labels, code and reference syntax', () => {
  const sample = [
    '[a.md](a.md "a.md") | [![图](b.svg)](c.md#图)',
    '`[a.md](a.md)`',
    '',
    '[ref]: <d.md> "d.md"',
    '',
    '```markdown',
    '[a.md](a.md)',
    '```',
  ];
  assert.equal(
    resolveMarkdownLinks(sample.join('\r\n'), (url) => '/docs/' + url),
    [
      '[a.md](/docs/a.md "a.md") | [![图](/docs/b.svg)](/docs/c.md#图)',
      sample[1],
      '',
      '[ref]: </docs/d.md> "d.md"',
      ...sample.slice(4),
    ].join('\r\n'),
  );
});

function metadata(dir) {
  const meta = JSON.parse(read(dir + '/meta.json'));
  assert.ok(meta.title?.trim(), dir + ' needs a label');
  assert.ok(Array.isArray(meta.pages), dir + ' needs an explicit page list');
  return meta.pages;
}

function checkDirectory(dir) {
  const names = [];
  const numbers = new Set();
  for (const entry of entries(dir)) {
    if (entry.name === 'meta.json') continue;
    const file = dir + '/' + entry.name;
    assert.ok(
      entry.isDirectory() ||
        (entry.isFile() && (file === index.file || entry.name.endsWith('.md'))),
      file,
    );
    const name = entry.name.replace(/\.mdx?$/, '');
    names.push(name);
    if (file !== index.file && !stages.includes(name)) {
      const no = /^(\d{2})-[^/]+$/.exec(name)?.[1];
      assert.ok(
        no && !numbers.has(no),
        file + ' needs a unique two-digit number',
      );
      numbers.add(no);
    }
    if (entry.isDirectory()) checkDirectory(file);
  }
  const ordered = metadata(dir);
  assert.deepEqual(
    [...ordered].sort(),
    names.sort(),
    dir + ' entries must match meta.json exactly',
  );
  if (ordered.some((n) => stages.includes(n)))
    assert.deepEqual(ordered, stages, dir);
}

test('all folders and numbered files have explicit navigation', () => {
  assert.deepEqual(metadata('.'), [
    './content/index',
    'ARCHITECTURE',
    'PROJECT',
    '...content',
  ]);
  checkDirectory('content');
  const modules = metadata('content').filter((n) => n !== 'index');
  assert.ok(modules.length > 0);
  assert.deepEqual(
    groups.map(([, id, name]) => id + '-' + name),
    modules,
  );
  assert.equal(new Set(pages.map((p) => p.url)).size, pages.length);
});

test('every current document is discoverable under its own domain', () => {
  for (const [i, heading] of groups.entries()) {
    const dir = 'content/' + heading[1] + '-' + heading[2] + '/';
    const section = index.body.slice(heading.index, groups[i + 1]?.index);
    const links = [...section.matchAll(/\]\(([^)#]+\.md)(?:#[^)]*)?\)/g)].map(
      ([, path]) => 'content/' + path,
    );
    const wanted = pages
      .filter((p) => !p.archived && p.file.startsWith(dir))
      .map((p) => p.file);
    assert.ok(wanted.length, dir);
    assert.deepEqual(links.sort(), wanted.sort(), dir + ' index coverage');
  }
  for (const page of pages) {
    assert.equal(
      (page.body.match(/^# /gm) ?? []).length,
      1,
      page.file + ' needs one H1',
    );
    assert.match(page.header, /^description: \S.+$/m, page.file);
    assert.match(
      page.body.trimStart(),
      /^# /,
      page.file + ' must start with its title',
    );
    const metaTitle = /^title: (.+)$/m.exec(page.header)?.[1];
    if (metaTitle) assert.equal(metaTitle, page.title, page.file + ' title');
    if (page.archived)
      assert.ok(
        !index.body.includes('](' + page.file.slice(8) + ')'),
        page.file,
      );
  }
});

function verifyDesign(page) {
  assert.match(
    page.header,
    /^owner: [a-z]+(?:-[a-z]+)*$/m,
    page.file + ' owner',
  );
  assert.match(
    page.header,
    /^status: (baseline|draft|accepted|migrating|active|archived)$/m,
    page.file + ' status',
  );
  assert.equal(
    page.archived,
    /^status: archived$/m.test(page.header),
    page.file + ' archival state',
  );
}

function declarations(page, kind, code) {
  const pattern =
    /^(?:\|[ \t]*|[-*][ \t]+|\d+\.[ \t]+)?(?:\*\*)?((N?FR|DEC|AC|T)-([A-Z]+)-\d{2,})\b/gm;
  const entries = new Map();
  for (const match of page.body.matchAll(pattern)) {
    const [, id, prefix, tag] = match;
    if (prefix !== kind) continue;
    assert.equal(tag, code, page.file + ' inconsistent ' + id);
    assert.ok(!entries.has(id), page.file + ' duplicate ' + id);
    entries.set(id, match.index);
  }
  assert.ok(entries.size, page.file + ' missing ' + kind);
  return entries;
}

function references(text) {
  return new Set(text.match(/\b(?:N?FR|DEC|AC|T)-[A-Z]+-\d+\b/g));
}

function primary(page, ...expected) {
  const intro = page.body.trimStart().split(/^## /m)[0];
  const refs = [...intro.matchAll(/\]\(([^#)]+\.md)\)/g)].map(([, file]) =>
    posix.join(posix.dirname(page.file), file),
  );
  assert.deepEqual(
    refs,
    expected.map((p) => p.file),
    page.file + ' primary references',
  );
}

function verifyTopic({ requirement, design, prd, plan }) {
  verifyDesign(design);
  primary(requirement, design);
  primary(design, requirement, plan);
  primary(prd, design);
  primary(plan, prd, design);
  assert.match(prd.body, /^> 主设计见\[/m, prd.file);
  assert.match(plan.body, /^> 主 PRD 见\[/m, plan.file);
  const code = /\bFR-([A-Z]+)-\d{2,}\b/.exec(requirement.body)?.[1];
  assert.ok(code, requirement.file);
  const needs = declarations(requirement, 'FR', code);
  const quality = declarations(requirement, 'NFR', code);
  const decisions = declarations(design, 'DEC', code);
  const acceptance = declarations(prd, 'AC', code);
  const work = declarations(plan, 'T', code);
  const defined = new Set(
    [needs, quality, decisions, acceptance, work].flatMap((items) => [
      ...items.keys(),
    ]),
  );
  for (const page of [requirement, design, prd, plan]) {
    for (const id of references(page.body))
      assert.ok(defined.has(id), page.file + ' unknown ' + id);
  }
  const designRefs = references(design.body);
  const prdRefs = references(prd.body);
  for (const id of needs.keys()) {
    assert.ok(
      decisions.has(id.replace(/^FR/, 'DEC')) || designRefs.has(id),
      design.file + ' missing ' + id,
    );
    assert.ok(
      acceptance.has(id.replace(/^FR/, 'AC')) || prdRefs.has(id),
      prd.file + ' missing ' + id,
    );
  }
  const targets = [...acceptance.keys(), ...quality.keys()];
  const offsets = [...work.values()];
  const tasks = offsets.map((start, i) =>
    references(plan.body.slice(start, offsets[i + 1]).split(/^## /m)[0]),
  );
  for (const task of tasks) {
    assert.ok(
      targets.some((id) => task.has(id)),
      plan.file + ' task without a verifiable target',
    );
  }
  for (const id of targets)
    assert.ok(
      tasks.some((task) => task.has(id)),
      plan.file + ' missing ' + id,
    );
  return code;
}

function topics() {
  const grouped = new Map();
  for (const page of pages) {
    const parts = page.file.split('/');
    if (parts.length !== 4) continue;
    const [root, domain, stage, base] = parts;
    assert.ok(stages.includes(stage), page.file);
    if (stage === 'design') verifyDesign(page);
    if (page.archived) continue;
    assert.ok(base.endsWith(suffix[stage] + '.md'), page.file);
    const key = [root, domain, base.slice(0, -suffix[stage].length - 3)].join(
      '/',
    );
    const topic = grouped.get(key) ?? {};
    assert.ok(!topic[stage], page.file);
    topic[stage] = page;
    grouped.set(key, topic);
  }
  return grouped;
}

test('each active topic has an owner, primary chain and actionable acceptance coverage', () => {
  const codes = new Set();
  for (const [key, topic] of topics()) {
    assert.deepEqual(Object.keys(topic).sort(), [...stages].sort(), key);
    const code = verifyTopic(topic);
    assert.ok(!codes.has(code), 'duplicate topic ' + code);
    codes.add(code);
  }
  assert.ok(codes.size);
});

test('contract checker rejects misrouted primary links, missing evidence, and partial archives', () => {
  const topic = topics().values().next().value;
  const { prd, plan, design } = topic;
  assert.throws(
    () =>
      verifyTopic({
        ...topic,
        prd: { ...prd, body: prd.body.replace('../design/', '../plan/') },
      }),
    /primary references/,
  );
  assert.throws(
    () =>
      verifyTopic({
        ...topic,
        plan: { ...plan, body: plan.body.replaceAll('AC-', 'XX-') },
      }),
    /verifiable target|missing AC/,
  );
  assert.throws(
    () =>
      verifyTopic({
        ...topic,
        plan: {
          ...plan,
          body: plan.body.replaceAll(
            /\bNFR-[A-Z]+-\d+\b/g,
            prd.body.match(/\bAC-[A-Z]+-\d+\b/)[0],
          ),
        },
      }),
    /missing NFR/,
  );
  assert.throws(
    () => verifyDesign({ ...design, archived: true }),
    /archival state/,
  );
  assert.throws(
    () =>
      verifyDesign({
        ...design,
        header: design.header.replace('owner:', 'writer:'),
      }),
    /owner/,
  );
});

test('identifiers must be defined once and resolve as complete references', () => {
  const topic = topics().values().next().value;
  const { requirement, design, plan } = topic;
  const id = /\bFR-[A-Z]+-\d+\b/.exec(requirement.body)[0];
  const withBody = (page, extra) => ({
    ...page,
    body: page.body + '\n' + extra,
  });
  assert.doesNotThrow(() =>
    verifyTopic({
      ...topic,
      requirement: withBody(requirement, '恢复时仍须遵守 ' + id + '。'),
    }),
  );
  assert.throws(
    () =>
      verifyTopic({
        ...topic,
        requirement: withBody(requirement, '- ' + id + ' 重复编号。'),
      }),
    /duplicate FR/,
  );
  assert.throws(
    () =>
      verifyTopic({
        ...topic,
        design: withBody(design, '参照 ' + id + '0。'),
      }),
    /unknown FR/,
  );
  const task = /\bT-[A-Z]+-\d+\b/.exec(plan.body)[0];
  const acceptance = /\bAC-[A-Z]+-\d+\b/.exec(plan.body)[0];
  assert.throws(
    () =>
      verifyTopic({
        ...topic,
        plan: withBody(plan, '- ' + task + ' 覆盖 ' + acceptance + '。'),
      }),
    /duplicate T/,
  );
});
