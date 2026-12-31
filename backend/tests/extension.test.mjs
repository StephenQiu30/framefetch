// Run with node --test backend/tests/extension.test.mjs; no browser profile used.
import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  call,
  downloadUrl,
  invitation,
  origin,
  workId,
} from '../../extension/client.js';

const pair = {
  port: '18111',
  pair_id: randomUUID(),
  token: randomBytes(32).toString('base64url'),
};
const base = 'http://127.0.0.1:18111';
const code = [pair.port, pair.pair_id, pair.token].join('.');
const work = 'kkGMgK9ZtnKfYAgnEtQxbv';

test('only an active tab and session storage, with optional loopback access', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('../../extension/manifest.json', import.meta.url)),
  );
  assert.deepEqual(manifest.permissions.sort(), ['activeTab', 'storage']);
  assert.deepEqual(manifest.optional_host_permissions, ['http://127.0.0.1/*']);
  for (const name of [
    'host_permissions',
    'content_scripts',
    'externally_connectable',
    'background',
    'web_accessible_resources',
  ])
    assert.equal(manifest[name], undefined);
  const id = createHash('sha256')
    .update(Buffer.from(manifest.key, 'base64'))
    .digest('hex')
    .slice(0, 32)
    .replace(/./g, (n) => String.fromCharCode(97 + parseInt(n, 16)));
  const server = readFileSync(
    new URL('../app/services/pairing.py', import.meta.url),
    'utf8',
  );
  assert.ok(server.includes('EXTENSION_ID = "' + id + '"'));
});

test('only a local target from a single invitation and UUID receipt', () => {
  assert.deepEqual(invitation(code), pair);
  assert.equal(origin(pair), base);
  for (const value of [
    '-1',
    '0',
    '65536',
    '1@elsewhere',
    '80/',
    '127.0.0.1',
    'http://localhost',
    ' 80 ',
  ]) {
    assert.equal(invitation(code.replace(pair.port + '.', value + '.')), null);
  }
  assert.equal(invitation(code + '.x'), null);
  assert.equal(invitation(code.slice(0, -1)), null);
  assert.throws(() => downloadUrl(pair, '../pairing/exchange'));
});

test('current locator, never the page, query, timestamp or credentials', () => {
  const canonical = 'https://framatube.org/w/' + work;
  assert.equal(workId(canonical + '?token=sentinel#secret'), work);
  const id = randomUUID();
  assert.equal(workId('https://framatube.org/videos/watch/' + id + '/'), id);
  for (const value of [
    undefined,
    '',
    canonical + '/extra',
    canonical.replace('https', 'http'),
    canonical.replace('.org', '.org.invalid'),
    canonical.replace('.org', '.org:8000'),
    canonical.replace('framatube', 'sender@framatube'),
    canonical.replace('/w/', '/download/'),
    'https://x.com/example/status/123',
    'chrome://settings',
  ])
    assert.equal(workId(value), null);
});

function endpoint(t, options = {}) {
  const calls = [];
  const key = createHash('sha256').update(pair.token).digest();
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(url);
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.referrerPolicy, 'no-referrer');
    assert.ok(!init.body.includes(pair.token) && !url.includes(pair.token));
    const body = JSON.parse(init.body);
    if (url.endsWith('/proof')) {
      assert.equal(init.headers.Authorization, undefined);
      assert.deepEqual(Object.keys(body).sort(), ['nonce', 'pair_id']);
      const input = [pair.port, pair.pair_id, body.nonce].join('.');
      const proof = createHmac('sha256', key)
        .update(options.wrong ? 'stale' : input)
        .digest('hex');
      return Response.json({ proof });
    }
    assert.equal(init.headers.Authorization, 'Bearer ' + pair.token);
    assert.deepEqual(body, { pair_id: pair.pair_id, work });
    return Response.json({ work });
  });
  return calls;
}

test('loopback proof precedes authentication and a fresh tab check', async (t) => {
  const calls = endpoint(t);
  const value = await call(pair, 'prepare', { work }, async () =>
    assert.equal(calls.length, 1),
  );
  assert.equal(value.work, work);
  assert.deepEqual(calls, [
    base + '/api/pairing/proof',
    base + '/api/pairing/prepare',
  ]);
});

test('a wrong endpoint receives no bearer or work', async (t) => {
  const calls = endpoint(t, { wrong: true });
  await assert.rejects(call(pair, 'confirm', { work }), /invalid/);
  assert.deepEqual(calls, [base + '/api/pairing/proof']);
});

test('a change during proof prevents confirmation', async (t) => {
  const calls = endpoint(t);
  await assert.rejects(
    call(pair, 'confirm', { work }, async () => {
      throw new Error('tab');
    }),
    /tab/,
  );
  assert.deepEqual(calls, [base + '/api/pairing/proof']);
});
