import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { PostgresJournal } from './journal.js';


// One session, no business schemas in the SQL search path. No persistent DDL.
test('PostgreSQL step reservation, budget and stale lease fencing', async () => {
  const db = new PrismaClient({ adapter: new PrismaPg({
    host: '127.0.0.1', port: Number(process.env.POSTGRES_PORT ?? 5432),
    user: process.env.POSTGRES_USER, password: process.env.POSTGRES_PASSWORD,
    database: process.env.POSTGRES_DB, max: 1, idleTimeoutMillis: 0,
    options: '-c search_path=pg_temp,pg_catalog',
  }) });
  const job = randomUUID(), runId = randomUUID(), binding = 'a'.repeat(64);
  const journal = new PostgresJournal(db, { runId, owner: 'test', attempt: 1, binding });
  const digest = 'b'.repeat(64);
  try {
    for (const name of ['analysis_jobs', 'analysis_runs', 'analysis_step_results']) {
      await db.$executeRawUnsafe('CREATE TEMP TABLE ' + name + ' AS SELECT * FROM public.' + name + ' WITH NO DATA');
    }
    await db.$executeRaw`ALTER TABLE pg_temp.analysis_step_results ADD PRIMARY KEY(run_id, step_key)`;
    await db.$executeRaw`INSERT INTO pg_temp.analysis_jobs
      (id,active_run_id,status,lease_owner,attempt,lease_expires_at)
      VALUES (${job}::uuid,${runId}::uuid,'running','test',1,now()+interval '2 minutes')`;
    await db.$executeRaw`INSERT INTO pg_temp.analysis_runs
      (id,job_id,status,run_no,execution_deadline,model_calls_used,execution_binding)
      VALUES (${runId}::uuid,${job}::uuid,'running',1,now()+interval '2 minutes',0,
        ${JSON.stringify({ binding_sha256: binding, max_model_calls: 2 })}::jsonb)`;
    assert.equal((await journal.begin('first', digest)).status, 'new');
    assert.equal((await journal.begin('first', digest)).status, 'unknown');
    await assert.rejects(journal.begin('first', binding), /input_changed/);
    await journal.complete('first', digest, 'verified');
    assert.deepEqual(await journal.begin('first', digest), { status: 'replay', value: 'verified' });
    await journal.begin('second', digest);
    await assert.rejects(journal.begin('third', digest), /budget_exhausted/);
    await db.$executeRaw`UPDATE pg_temp.analysis_jobs SET attempt = 2`;
    await assert.rejects(journal.complete('second', digest, 'late'), /lease_lost/);
  } finally { await db.$disconnect(); }
});
