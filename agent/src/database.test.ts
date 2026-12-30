import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { inspect } from './preflight.js';
import { Availability } from './availability.js';

// One session, no business schemas in the SQL search path. No persistent DDL.
test('PostgreSQL fences active assignments, generations, leases, payments and report receipts', async () => {
  const db = new PrismaClient({ adapter: new PrismaPg({
    host: '127.0.0.1', port: Number(process.env.POSTGRES_PORT ?? 5432),
    user: process.env.POSTGRES_USER, password: process.env.POSTGRES_PASSWORD,
    database: process.env.POSTGRES_DB, max: 1, idleTimeoutMillis: 0,
    options: '-c search_path=pg_temp,pg_catalog',
  }, { schema: 'pg_temp' }) });
  const job = randomUUID(), runId = randomUUID(), event = randomUUID(), report = randomUUID();
  const ref = { jobId: job, id: runId, eventId: event, runNo: 1, version: 0 };
  const inspectCurrent = () => inspect(db, ref);
  let gateway = true;
  const registry = new Availability(db, { schema: 5, version: 'test', interval: 10, timeout: 900 },
    async () => gateway);
  try {
    for (const name of ['analysis_jobs', 'analysis_runs', 'analysis_step_results',
        'analysis_worker_heartbeats', 'outbox_events', 'analysis_report_versions']) {
      await db.$executeRawUnsafe('CREATE TEMP TABLE ' + name + ' AS SELECT * FROM public.' + name + ' WITH NO DATA');
    }
    await db.$executeRaw`ALTER TABLE pg_temp.analysis_worker_heartbeats ADD PRIMARY KEY(worker_id)`;
    await registry.join(false);
    assert.equal(await db.analysisWorkerHeartbeat.count(), 0);
    await registry.join(true);
    assert.equal(registry.ready, true);
    const assigned = registry.signal;
    await registry.refresh();
    assert.equal(await db.analysisWorkerHeartbeat.count(), 1);
    gateway = false;
    await registry.refresh();
    assert.equal(registry.ready, false);
    assert.equal(await db.analysisWorkerHeartbeat.count(), 0);
    gateway = true;
    await Promise.all([registry.refresh(), registry.join(false)]);
    assert.equal(assigned.aborted, true);
    assert.equal(await db.analysisWorkerHeartbeat.count(), 0);

    assert.equal(await inspectCurrent(), 'stale');
    await db.$executeRaw`INSERT INTO pg_temp.analysis_jobs
      (id,active_run_id,status) VALUES (${job}::uuid,${runId}::uuid,'queued')`;
    await db.$executeRaw`INSERT INTO pg_temp.analysis_runs
      (id,job_id,status,run_no) VALUES (${runId}::uuid,${job}::uuid,'queued',1)`;
    assert.equal(await inspectCurrent(), 'invalid');
    const request = JSON.stringify({ job_id: job, run_id: runId, run_no: 1, version: 0 });
    await db.$executeRaw`INSERT INTO pg_temp.outbox_events (id,aggregate_type,aggregate_id,event_type,payload)
      VALUES (${event}::uuid,'analysis_job',${job}::uuid,'analysis.requested',${request}::jsonb)`;
    assert.equal(await inspectCurrent(), 'queued');
    assert.equal(await inspect(db, { ...ref, version: 1 }), 'invalid');
    assert.equal(await inspect(db, { ...ref, runNo: 2 }), 'stale');
    await db.$executeRaw`INSERT INTO pg_temp.analysis_step_results (run_id,status) VALUES (${runId}::uuid,'started')`;
    assert.equal(await inspectCurrent(), 'pending');
    await db.$executeRaw`UPDATE pg_temp.analysis_jobs SET status='running',lease_expires_at=now()+interval '2 minutes'`;
    await db.$executeRaw`UPDATE pg_temp.analysis_runs SET status='running'`;
    assert.equal(await inspectCurrent(), 'pending');
    await db.$executeRaw`UPDATE pg_temp.analysis_jobs SET lease_expires_at=now()-interval '1 second'`;
    assert.equal(await inspectCurrent(), 'expired');
    await db.$executeRaw`UPDATE pg_temp.analysis_jobs SET stage='publishing'`;
    await db.$executeRaw`UPDATE pg_temp.analysis_runs SET stage='publishing'`;
    await db.$executeRaw`INSERT INTO pg_temp.analysis_report_versions (id,job_id,run_id)
      VALUES (${report}::uuid,${job}::uuid,${runId}::uuid)`;
    assert.equal(await inspectCurrent(), 'pending');
    const body = JSON.stringify({ job_id: job, run_id: runId, report_id: report });
    await db.$executeRaw`INSERT INTO pg_temp.outbox_events (id,aggregate_type,aggregate_id,event_type,payload)
      VALUES (${randomUUID()}::uuid,'analysis_report',${report}::uuid,
        'analysis.report.publish.requested',${body}::jsonb)`;
    assert.equal(await inspectCurrent(), 'published');
    await db.$executeRaw`UPDATE pg_temp.analysis_jobs SET status='succeeded'`;
    await db.$executeRaw`UPDATE pg_temp.analysis_runs SET status='succeeded'`;
    assert.equal(await inspectCurrent(), 'terminal');
    await db.$executeRaw`UPDATE pg_temp.analysis_jobs SET cancel_requested_at=now()`;
    assert.equal(await inspectCurrent(), 'stale');
  } finally {
    await registry.join(false);
    await db.$disconnect();
  }
});
