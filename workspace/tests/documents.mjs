import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const workspace = fileURLToPath(new URL('../', import.meta.url));
export const repo = dirname(resolve(workspace));
export const read = (path) => readFileSync(resolve(workspace, path), 'utf8');
export const entries = (path) =>
  readdirSync(resolve(workspace, path), { withFileTypes: true });

export function documents() {
  const pages = [];
  function include(file, url) {
    const text = read(file);
    const header = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text)?.[1] ?? '';
    const body = text
      .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
      .replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1\s*$/gm, '');
    pages.push({
      file,
      url,
      text,
      body,
      header,
      title: /^# (.+)$/m.exec(body)?.[1],
      archived: /^archived: true$/m.test(header),
    });
  }
  include('ARCHITECTURE.md', '/docs/architecture');
  include('PROJECT.md', '/docs/project');
  function walk(dir) {
    for (const entry of entries(dir)) {
      const file = dir + '/' + entry.name;
      if (entry.isDirectory()) walk(file);
      else if (/\.mdx?$/.test(file)) {
        const key = relative('content', file)
          .split(sep)
          .join('/')
          .replace(/\.mdx?$/, '');
        include(file, key === 'index' ? '/docs' : '/docs/' + key);
      }
    }
  }
  walk('content');
  return pages;
}
