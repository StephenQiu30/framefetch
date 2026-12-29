import { cpSync, mkdtempDisposableSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export function snapshot(workspace) {
  const id = () => readFileSync(resolve(workspace, '.next/BUILD_ID'), 'utf8');
  const expected = id();
  const release = mkdtempDisposableSync(resolve(tmpdir(), 'framefetch-docs-'));
  try {
    cpSync(resolve(workspace, '.next/standalone'), release.path, {
      recursive: true,
    });
    for (const path of ['public', '.next/static'])
      cpSync(resolve(workspace, path), resolve(release.path, path), {
        recursive: true,
      });
    const actual = readFileSync(
      resolve(release.path, '.next/BUILD_ID'),
      'utf8',
    );
    if (actual !== expected || id() !== expected)
      throw new Error('Workspace build changed while copying the release');
    return release;
  } catch (error) {
    release.remove();
    throw error;
  }
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: { hostname: { type: 'string' }, port: { type: 'string' } },
  });
  if (values.hostname !== '127.0.0.1' || !/^\d+$/.test(values.port ?? ''))
    throw new Error('A loopback address and port are required');
  const original = process.cwd();
  const release = snapshot(original);
  process.once('exit', () => {
    process.chdir(original);
    release.remove();
  });
  process.env.HOSTNAME = values.hostname;
  process.env.PORT = values.port;
  await import(pathToFileURL(resolve(release.path, 'server.js')).href);
}
