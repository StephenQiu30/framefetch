import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { visit } from 'unist-util-visit';
import { documents, workspace } from './documents.mjs';

const pages = documents();
const active = pages.filter((p) => !p.archived);

async function launch(t) {
  const root = resolve(workspace, '.next/standalone');
  // Mirror the runtime stage of the Dockerfile, including the files Next omits.
  for (const path of ['public', '.next/static'])
    await cp(resolve(workspace, path), resolve(root, path), {
      recursive: true,
    });
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise((done) => socket.close(done));
  const server = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      HOSTNAME: '127.0.0.1',
      PORT: String(port),
      NEXT_TELEMETRY_DISABLED: '1',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
    windowsHide: true,
  });
  const exit = once(server, 'exit');
  t.after(async () => {
    if (server.exitCode === null) server.kill();
    await exit;
  });
  return { port, server };
}

async function reader(t) {
  const configured = process.env.FRAMEFETCH_WORKSPACE_TEST_PORT;
  const { port, server } =
    configured === undefined
      ? await launch(t)
      : { port: Number(configured), server: null };
  assert.ok(
    Number.isInteger(port) && port >= 1 && port <= 65535,
    'invalid loopback port',
  );
  const origin = 'http://127.0.0.1:' + port;
  const get = (path, accept = '*/*') =>
    fetch(origin + path, {
      redirect: 'manual',
      headers: { accept },
      signal: AbortSignal.timeout(15000),
    });
  const deadline = Date.now() + 60_000;
  while (true) {
    try {
      const root = await get('/');
      assert.ok([307, 308].includes(root.status), 'root redirect');
      assert.equal(
        new URL(root.headers.get('location'), origin).pathname,
        '/docs',
      );
      await root.body?.cancel();
      return get;
    } catch (error) {
      if (
        !(error instanceof TypeError) ||
        (server && server.exitCode !== null) ||
        Date.now() >= deadline
      )
        throw error;
      await wait(100);
    }
  }
}

function media(response, type, path) {
  assert.equal(response.status, 200, path);
  assert.ok(
    response.headers.get('content-type')?.startsWith(type),
    path + ' ' + type,
  );
}
function cacheSafe(response) {
  const vary = (response.headers.get('vary') ?? '').toLowerCase().split(/,\s*/);
  for (const name of [
    'rsc',
    'next-router-state-tree',
    'next-router-prefetch',
    'next-router-segment-prefetch',
  ]) {
    assert.ok(vary.includes(name), 'missing Vary value ' + name);
  }
  if (vary.includes('accept')) return;
  const value = response.headers.get('cache-control') ?? '';
  assert.match(
    value,
    /\bprivate\b/i,
    'shared cache would mix representations of ' + response.url,
  );
  assert.match(value, /\bno-store\b/i);
}

test('production standalone reading and model interfaces', async (t) => {
  const get = await reader(t);
  await t.test(
    'the runtime includes the styles and public downloads',
    async () => {
      const page = await get('/docs', 'text/html');
      media(page, 'text/html', 'index');
      const styles = [
        ...(await page.text()).matchAll(
          /href="(\/_next\/static\/[^"]+\.css(?:\?[^"]*)?)"/g,
        ),
      ];
      assert.ok(styles.length, 'no stylesheet on index');
      for (const [, path] of styles) {
        const response = await get(path);
        media(response, 'text/css', path);
        assert.ok((await response.text()).length, path);
      }
      for (const [file, type] of [
        ['logo.svg', 'image/svg+xml'],
        ['platform-acceptance.csv', 'text/csv'],
      ]) {
        const response = await get('/' + file);
        media(response, type, file);
        const expected = await readFile(resolve(workspace, 'public', file));
        assert.ok(
          Buffer.from(await response.arrayBuffer()).equals(expected),
          file,
        );
      }
    },
  );
  await t.test(
    'HTML and negotiated Markdown cannot share a cached response',
    async () => {
      for (const path of [
        '/docs',
        '/docs/architecture',
        '/docs/03-链接解析/design/01-解析引擎设计',
      ]) {
        for (const type of ['text/html', 'text/markdown', 'text/html']) {
          const res = await get(path, type);
          media(res, type, path);
          cacheSafe(res);
          await res.body.cancel();
        }
      }
    },
  );

  await t.test(
    'every page has one heading, working links and exact original bytes',
    async () => {
      const html = new Map();
      for (const { url, title, text, file } of pages) {
        const page = await get(url, 'text/html');
        media(page, 'text/html', url);
        const markup = await page.text();
        html.set(url, markup);
        assert.equal(markup.match(/<h1\b/g)?.length, 1, file);
        assert.ok(markup.includes('>' + title + '</h1>'), file + ' heading');
        const original = await get(url + '.md', 'text/markdown');
        media(original, 'text/markdown', url + '.md');
        assert.ok(
          Buffer.from(await original.arrayBuffer()).equals(Buffer.from(text)),
          file + ' original',
        );
      }
      for (const [url, markup] of html) {
        const body = markup.match(/<article\b[^>]*>([\s\S]*?)<\/article>/)?.[1];
        assert.ok(body, url + ' article');
        for (const [, href] of body.matchAll(/href="([^"]+)"/g)) {
          if (/^https?:|^mailto:|^\/platform-acceptance\.csv/.test(href))
            continue;
          const [path, anchor] = decodeURI(href).split('#');
          const target = html.get(path || url);
          assert.ok(target, url + ' -> ' + href);
          if (anchor)
            assert.ok(
              target.includes('id="' + anchor + '"'),
              url + ' missing ' + href,
            );
        }
      }
      const home = html.get('/docs');
      assert.ok(
        home.includes('复制 Markdown') && home.includes('本页目录'),
        'Chinese controls',
      );
      assert.ok(
        home.includes(
          'https://github.com/StephenQiu30/framefetch/blob/main/BACKLOG.md',
        ),
      );
      const og = await get('/og/docs/architecture/image.png');
      media(og, 'image/png', 'Open Graph image');
      assert.equal(
        Buffer.from(await og.arrayBuffer())
          .subarray(0, 8)
          .toString('hex'),
        '89504e470d0a1a0a',
      );
    },
  );

  await t.test(
    'model catalog and full text cover every active page exactly once',
    async () => {
      const catalog = await get('/llms.txt');
      const all = await get('/llms-full.txt');
      media(catalog, 'text/plain', 'catalog');
      media(all, 'text/plain', 'full text');
      const links = [
        ...(await catalog.text()).matchAll(/\]\((\/docs[^)]*\.md)\)/g),
      ].map((m) => decodeURI(m[1]));
      assert.deepEqual(links.sort(), active.map((p) => p.url + '.md').sort());
      const full = await all.text();
      const headings = [...full.matchAll(/^# .+ \((\/docs[^)]*)\)$/gm)].map(
        (m) => decodeURI(m[1]),
      );
      assert.deepEqual(headings.sort(), active.map((p) => p.url).sort());
      const urls = new Set(pages.map((p) => p.url));
      for (const { url, title } of active) {
        const direct = await get('/llms.mdx' + url + '.md');
        const negotiated = await get(url, 'text/markdown');
        media(direct, 'text/markdown', url);
        media(negotiated, 'text/markdown', url);
        const body = await direct.text();
        assert.ok(body.startsWith('# ' + title + ' ('), url + ' title');
        assert.ok(
          (await negotiated.text()) === body,
          url + ' content negotiation',
        );
        assert.ok(full.includes(body.trim()), url + ' absent from full text');
        visit(fromMarkdown(body), ['link', 'image', 'definition'], (node) => {
          if (
            /^(?:https?:|mailto:|#|\/platform-acceptance\.csv)/i.test(node.url)
          )
            return;
          const path = decodeURI(node.url.split(/[?#]/)[0]);
          assert.ok(urls.has(path), url + ' -> ' + node.url);
        });
        if (url === '/docs/project') {
          assert.ok(body.includes('[领域索引](/docs)'));
          assert.ok(
            body.includes(
              '[AGENTS](https://github.com/StephenQiu30/framefetch/blob/main/AGENTS.md)',
            ),
          );
        }
        if (url.endsWith('/06-需求分析与软件需求规格模板'))
          assert.ok(body.includes('[示例设计](../design/01-示例设计.md)'));
      }
      for (const page of pages.filter((p) => p.archived)) {
        assert.equal(
          (await get('/llms.mdx' + page.url + '.md')).status,
          404,
          page.url,
        );
      }
    },
  );

  await t.test(
    'Chinese titles, stable IDs and navigation hits resolve',
    async () => {
      const urls = new Set(active.map((p) => p.url));
      for (const [query, target] of [
        ['解析引擎', '/design/01-解析引擎设计'],
        ['AC-RUN-02', '/prd/02-分析Harness'],
        ['工程规范', '/project'],
      ]) {
        const result = await get(
          '/api/search?query=' + encodeURIComponent(query),
        );
        media(result, 'application/json', query);
        const hits = await result.json();
        assert.ok(
          hits.some((hit) => decodeURI(hit.url).includes(target)),
          query,
        );
        for (const hit of hits)
          assert.ok(urls.has(decodeURI(hit.url).split('#')[0]), hit.url);
      }
      for (const path of [
        '/docs/MISSING.md',
        '/docs/no-such-page',
        '/docs/AGENTS.md',
        '/docs/README.md',
        '/llms.mdx/docs/AGENTS.md',
      ]) {
        const res = await get(path);
        assert.equal(res.status, 404, path);
        await res.body?.cancel();
      }
    },
  );
});
