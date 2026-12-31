import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const workspace = fileURLToPath(new URL('../', import.meta.url));
export const read = (path) => readFileSync(resolve(workspace, path), 'utf8');
export const entries = (path) =>
  readdirSync(resolve(workspace, path), { withFileTypes: true });

export function documents() {
  return readdirSync(resolve(workspace, 'content/docs'), { recursive: true })
    .filter((path) => /\.mdx?$/.test(path))
    .map((path) => {
      const file = 'content/docs/' + path.replaceAll('\\', '/');
      const [, header, body] = read(file).split(/^---\s*$/m);
      return { file, header, body };
    });
}
