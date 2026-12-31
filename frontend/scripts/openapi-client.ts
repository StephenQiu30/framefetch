import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { generateService } from '@umijs/openapi';
import { openApiConfig } from '../openapi2ts.config';

function files(directory: string) {
  return existsSync(directory) ? readdirSync(directory).sort() : [];
}

async function processContract(action: 'check' | 'generate', schema?: string) {
  const input = resolve(schema || 'tests/fixtures/openapi.json');
  const target = resolve(schema ? 'src/api' : 'tests');
  const output = join(target, 'generated');
  const temp = mkdtempSync(join(target, '.openapi-'));
  const candidate = join(temp, 'generated');
  console.log(schema ? '检查后端公开契约' : '检查隔离测试契约');
  try {
    // Only pass parsed local JSON to Umi, which otherwise loads input via require().
    const document = JSON.parse(readFileSync(input, 'utf8'));
    if (!document.openapi?.startsWith('3.') || !document.paths)
      throw new Error('需要 OpenAPI 3 JSON');
    if (schema) {
      for (const [path, method] of [
        ['/api/downloads', 'post'],
        ['/api/downloads/{job_id}', 'get'],
        ['/api/downloads/{job_id}/file', 'get'],
      ]) {
        if (!document.paths[path]?.[method]) {
          throw new Error('缺少下载接口 ' + method + ' ' + path);
        }
      }
    }
    const snapshot = join(temp, 'schema.json');
    writeFileSync(snapshot, JSON.stringify(document));
    await generateService(openApiConfig(snapshot, temp, !schema));
    const names = files(candidate);
    if (
      !names.includes('typings.d.ts') ||
      !names.includes('index.ts') ||
      names.length < 3
    ) {
      throw new Error('生成的客户端不完整');
    }
    if (action === 'check') {
      const previous = files(output);
      const changed = [...new Set([...names, ...previous])].filter(
        (name) =>
          !names.includes(name) ||
          !previous.includes(name) ||
          !readFileSync(join(output, name)).equals(
            readFileSync(join(candidate, name)),
          ),
      );
      if (changed.length)
        throw new Error('生成文件存在差异 ' + changed.join(', '));
      return;
    }
    const backup = join(temp, 'previous');
    if (existsSync(output)) renameSync(output, backup);
    try {
      renameSync(candidate, output);
    } catch (error) {
      if (existsSync(backup)) renameSync(backup, output);
      throw error;
    }
  } finally {
    if (!existsSync(join(temp, 'previous')) || existsSync(output)) {
      rmSync(temp, { recursive: true, force: true });
    }
  }
}

async function run() {
  const action = process.argv[2];
  if (action !== 'check' && action !== 'generate')
    throw new Error('需要 check 或 generate');
  const schema = process.env.OPENAPI_SCHEMA_PATH;
  if (schema) return processContract(action, schema);
  await processContract(action);
  if (action === 'check')
    await processContract(action, 'openapi/downloads.json');
}

run().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : '契约生成失败');
  process.exitCode = 1;
});
