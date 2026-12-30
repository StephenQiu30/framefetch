import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { parseReference, type Receipt, type Reference } from './preflight.js';

export interface Delivery {
  value: Buffer | null;
  offset: string;
}

interface Actions {
  inspect(ref: Reference): Promise<Receipt>;
  execute(body: Buffer, signal: AbortSignal): Promise<void>;
  quarantine(): Promise<void>;
  commit(next: string): Promise<void>;
}

export class NotSettled extends Error {}

export async function deliver(record: Delivery, actions: Actions, signal: AbortSignal) {
  signal.throwIfAborted();
  const ref = parseReference(record.value);
  let state = ref ? await actions.inspect(ref) : 'invalid';
  signal.throwIfAborted();
  if (state === 'invalid') {
    await actions.quarantine();
  } else if (state === 'queued' || state === 'expired') {
    await actions.execute(record.value!, signal);
    signal.throwIfAborted();
    state = await actions.inspect(ref!);
    if (state !== 'terminal' && state !== 'published' && state !== 'stale')
      throw new NotSettled('unresolved');
  } else if (state === 'pending') {
    throw new NotSettled('pending');
  }
  signal.throwIfAborted();
  await actions.commit((BigInt(record.offset) + 1n).toString());
}

const python = '/app/backend/.venv/bin/python';
const entry = ['-m', 'app.workers.analysis.main'];
function environment() {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (['PATH', 'HOME', 'LANG', 'TZ', 'APP_ENV', 'SERVICE_ROLE', 'DATABASE_URL',
         'AI_PROVIDER_ENCRYPTION_KEY', 'SCREENPLAY_ANALYSIS_ENABLED', 'PYTHONDONTWRITEBYTECODE',
         'ANALYSIS_ENABLED', 'ANALYSIS_TIMEOUT_SECONDS', 'ANALYSIS_WORKSPACE_ROOT',
         'ANALYSIS_WORKER_HEARTBEAT_SECONDS', 'APP_VERSION',
         'ANALYSIS_FFMPEG_BINARY', 'ANALYSIS_FFPROBE_BINARY', 'ANALYSIS_MAX_SCREENPLAY_BYTES',
         'ANALYSIS_SCREENPLAY_SINGLE_CALL_CHARACTERS', 'MINIO_ENDPOINT', 'MINIO_BUCKET',
         'MINIO_REGION', 'MINIO_ACCESS_KEY', 'MINIO_SECRET_KEY', 'MINIO_INTERNAL_SECURE'].includes(name)) {
      env[name] = value;
    }
  }
  return { cwd: '/app/backend', shell: false, env };
}

export interface Capabilities { version: string; schema: number; interval: number; timeout: number }

// Use the same configuration validator and protocol version as the API.
export async function checkDomain(): Promise<Capabilities> {
  const { stdout } = await promisify(execFile)(python, [...entry, '--check'], {
    ...environment(), timeout: 30_000, maxBuffer: 1024,
  });
  const { version, schema, interval, timeout } = JSON.parse(stdout);
  if (typeof version !== 'string' || !version || !Number.isInteger(schema) || schema < 1 ||
      !Number.isFinite(interval) || interval < 1 || !Number.isFinite(timeout) || timeout < 1)
    throw Error('invalid_worker_configuration');
  return { version, schema, interval, timeout };
}

// One fixed executable per command. Only the validated reference crosses stdin.
// The child owns the existing lease, media tools, receipts and report transaction.
export function execute(body: Buffer, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const child = spawn(python, entry, {
      ...environment(), stdio: ['pipe', 'ignore', 'ignore'],
    });
    let force: NodeJS.Timeout | undefined;
    const terminate = () => {
      child.kill('SIGTERM');
      force = setTimeout(() => child.kill('SIGKILL'), 15_000);
    };
    const failure = () => reject(new Error('analysis_execution_unavailable'));
    child.once('error', failure);
    child.stdin.once('error', () => { /* early exit handled by close */ });
    signal.addEventListener('abort', terminate, { once: true });
    child.once('close', code => {
      signal.removeEventListener('abort', terminate);
      clearTimeout(force);
      if (code === 0 && !signal.aborted) resolve();
      else failure();
    });
    child.stdin.end(body);
  });
}
