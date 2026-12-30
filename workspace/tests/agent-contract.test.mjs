import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { profiles } from '../../agent/src/profiles.ts';
import { inspect, parseReference } from '../../agent/src/preflight.ts';
import { read, repo } from './documents.mjs';

const backend = resolve(repo, 'backend');
const localPython = resolve(
  backend,
  '.venv',
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
);
const python =
  process.env.PYTHON ?? (existsSync(localPython) ? localPython : 'python');

// Use the producer's encoder and consumer's parser without starting either service.
function published() {
  return execFileSync(
    python,
    [
      '-c',
      `
from datetime import UTC, datetime
from sys import stdout
from uuid import UUID
from app.integrations.messaging.envelope import EventEnvelope

job_id, run_id, event_id = (UUID(int=n) for n in (1, 2, 3))
event = EventEnvelope(
    schema_version=1, event_id=event_id, aggregate_id=job_id,
    event_type="analysis.requested", occurred_at=datetime(2025, 1, 1, tzinfo=UTC),
    payload={"job_id": str(job_id), "run_id": str(run_id), "run_no": 1, "version": 1},
)
stdout.buffer.write(event.to_bytes())
`,
    ],
    { cwd: backend },
  );
}

test('the Python producer and Agent consumer agree on a complete analysis event', async () => {
  const bytes = published();
  const event = JSON.parse(bytes.toString());
  const { job_id, run_id, run_no } = event.payload;
  const ref = {
    jobId: job_id,
    id: run_id,
    runNo: run_no,
    version: 1,
    eventId: event.event_id,
  };
  assert.deepEqual(parseReference(bytes), ref);
  for (const invalid of [
    event.payload,
    { job_id, run_id, run_no },
    { ...event, event_type: 'download.requested' },
    { ...event, aggregate_id: run_id },
    { ...event, schema_version: 2 },
    { ...event, occurred_at: '2025-02-30T00:00:00Z' },
    { ...event, occurred_at: 1234 },
    { ...event, payload: { ...event.payload, run_no: 0 } },
    { ...event, payload: { ...event.payload, extra: true } },
  ]) {
    const raw = Buffer.from(JSON.stringify(invalid));
    assert.equal(parseReference(raw), null);
  }
  let reads = 0;
  const db = {
    $queryRaw: async (_sql, eventId, request, jobId, runId, runNo) => {
      reads++;
      assert.equal(eventId, ref.eventId);
      assert.deepEqual(JSON.parse(request), event.payload);
      assert.equal(jobId, ref.jobId);
      assert.equal(runId, ref.id);
      assert.equal(runNo, ref.runNo);
      return [];
    },
  };
  assert.equal(await inspect(db, ref), 'stale');
  assert.equal(reads, 1);
});

test('protocol dependency versions match the reviewed engineering baseline', () => {
  const { packages } = JSON.parse(read('../agent/package-lock.json'));
  const standard = read('PROJECT.md');
  for (const name of [
    '@earendil-works/pi-agent-core',
    '@earendil-works/pi-ai',
    '@prisma/client',
    'kafkajs',
  ]) {
    const installed = packages['node_modules/' + name];
    assert.ok(installed?.version, name);
    assert.ok(
      standard.includes(name + '@' + installed.version),
      name + ' review the SDK change and update PROJECT.md',
    );
  }
});

test('every public profile maps to one exact private agent route', () => {
  const published = execFileSync(
    python,
    [
      '-c',
      `
import json
from app.services.ai_provider_presets import OFFICIAL_PROVIDER_PRESETS
print(json.dumps([dict(id=p.id, engine=p.engine.value, base=p.base_url,
                       catalog=p.supports_models_endpoint) for p in OFFICIAL_PROVIDER_PRESETS]))
`,
    ],
    { cwd: backend, encoding: 'utf8' },
  );
  assert.deepEqual(JSON.parse(published), profiles);
  assert.equal(
    new Set(profiles.map((profile) => profile.id)).size,
    profiles.length,
  );
});
