import assert from 'node:assert/strict';
import { posix } from 'node:path';
import test from 'node:test';
import { documents, entries, read } from './documents.mjs';

const pages = documents();
const files = new Map(pages.map((p) => [p.file, p]));
const requiredStages = ['requirement', 'design', 'prd'];
const stages = [...requiredStages, 'plan'];
const suffix = {
  requirement: '需求',
  design: '设计',
  prd: '',
  plan: '计划',
};
const index = files.get('content/docs/index.mdx');
const groups = [...index.body.matchAll(/^## (\d{2}) · (.+)$/gm)];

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
    if (dir !== 'content/docs' && !stages.includes(name)) {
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
    assert.deepEqual(
      ordered,
      ordered.includes('plan') ? stages : requiredStages,
      dir,
    );
}

test('all folders and numbered files have explicit navigation', () => {
  assert.deepEqual(metadata('content/docs').slice(0, 3), [
    'index',
    'architecture',
    'project',
  ]);
  checkDirectory('content/docs');
  const modules = metadata('content/docs').slice(3);
  assert.ok(modules.length > 0);
  assert.deepEqual(
    groups.map(([, id, name]) => id + '-' + name),
    modules,
  );
});

test('every current document is discoverable under its own domain', () => {
  for (const [i, heading] of groups.entries()) {
    const dir = 'content/docs/' + heading[1] + '-' + heading[2] + '/';
    const section = index.body.slice(heading.index, groups[i + 1]?.index);
    const links = [...section.matchAll(/\]\(([^)#]+\.md)(?:#[^)]*)?\)/g)].map(
      ([, path]) => posix.join('content/docs', path),
    );
    const wanted = pages
      .filter((p) => p.file.startsWith(dir))
      .map((p) => p.file);
    assert.ok(wanted.length, dir);
    assert.deepEqual(links.sort(), wanted.sort(), dir + ' index coverage');
  }
  for (const page of pages) {
    assert.match(page.header, /^title: \S.+$/m, page.file);
    assert.match(page.header, /^description: \S.+$/m, page.file);
    assert.doesNotMatch(page.body, /^# /m, page.file);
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
    Boolean(page.archived),
    /^status: archived$/m.test(page.header),
    page.file + ' archival state',
  );
}

function declarations(page, kind, code) {
  const pattern =
    /^(?:\|[ \t]*|[-*][ \t]+|\d+\.[ \t]+)?(?:\*\*)?((N?FR|DEC|AC)-([A-Z]+)-\d{2,})\b/gm;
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
  return new Set(text.match(/\b(?:N?FR|DEC|AC)-[A-Z]+-\d+\b/g));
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
  primary(design, requirement, prd);
  primary(prd, design);
  if (plan) {
    primary(plan, requirement, design, prd);
    assert.match(plan.body, /^## 单一职责$/m, plan.file);
    assert.match(plan.body, /\bAC-[A-Z]+-\d+\b/, plan.file);
  }
  assert.match(prd.body, /^> 主设计见\[/m, prd.file);
  const code = /\bFR-([A-Z]+)-\d{2,}\b/.exec(requirement.body)?.[1];
  assert.ok(code, requirement.file);
  const needs = declarations(requirement, 'FR', code);
  const quality = declarations(requirement, 'NFR', code);
  const decisions = declarations(design, 'DEC', code);
  const acceptance = declarations(prd, 'AC', code);
  const defined = new Set(
    [needs, quality, decisions, acceptance].flatMap((items) => [
      ...items.keys(),
    ]),
  );
  for (const page of [requirement, design, prd, plan].filter(Boolean)) {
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
  for (const id of quality.keys())
    assert.ok(prdRefs.has(id), prd.file + ' missing ' + id);
  return code;
}

function topics() {
  const grouped = new Map();
  for (const page of pages) {
    const parts = page.file.slice('content/'.length).split('/');
    if (parts.length !== 4) continue;
    const [root, domain, stage, base] = parts;
    assert.ok(stages.includes(stage), page.file);
    if (stage === 'design' || stage === 'plan') verifyDesign(page);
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
    const expected = topic.plan ? stages : requiredStages;
    assert.deepEqual(Object.keys(topic).sort(), [...expected].sort(), key);
    const code = verifyTopic(topic);
    assert.ok(!codes.has(code), 'duplicate topic ' + code);
    codes.add(code);
  }
  assert.ok(codes.size);
});

test('plans must name responsibilities and reference their own acceptance cases', () => {
  const topic = [...topics().values()].find((item) => item.plan);
  assert.ok(topic);
  const { plan } = topic;
  const check = (body) => verifyTopic({ ...topic, plan: { ...plan, body } });
  assert.throws(
    () => check(plan.body.replace('../prd/', '../design/')),
    /primary references/,
  );
  assert.throws(() => check(plan.body.replace('## 单一职责', '## 其他')));
  assert.throws(() => check(plan.body + ' AC-UNKNOWN-99'), /unknown AC/);
});

test('contract checker rejects misrouted primary links, missing evidence, and partial archives', () => {
  const topic = topics().values().next().value;
  const { prd, design } = topic;
  assert.throws(
    () =>
      verifyTopic({
        ...topic,
        prd: {
          ...prd,
          body: prd.body.replace('../design/', '../requirement/'),
        },
      }),
    /primary references/,
  );
  assert.throws(
    () =>
      verifyTopic({
        ...topic,
        prd: { ...prd, body: prd.body.replaceAll('AC-', 'XX-') },
      }),
    /missing AC/,
  );
  assert.throws(
    () =>
      verifyTopic({
        ...topic,
        prd: { ...prd, body: prd.body.replaceAll('NFR-', 'XX-') },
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
  const { requirement, design } = topic;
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
  const acceptance = /\bAC-[A-Z]+-\d+\b/.exec(topic.prd.body)[0];
  assert.throws(
    () =>
      verifyTopic({
        ...topic,
        prd: withBody(topic.prd, '- ' + acceptance + ' 重复验收。'),
      }),
    /duplicate AC/,
  );
});
