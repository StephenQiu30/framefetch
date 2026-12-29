import type { Prisma, PrismaClient } from '@prisma/client';
import type { RunJournal } from './analysis.js';

type Lease = { runId: string; owner: string; attempt: number; binding: string };

export class PostgresJournal implements RunJournal {
  constructor(private db: PrismaClient, private lease: Lease) {}

  private async lock(tx: Prisma.TransactionClient) {
    const { runId, owner, attempt, binding } = this.lease;
    const jobs = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM analysis_jobs WHERE active_run_id = ${runId}::uuid
        AND status = 'running' AND deleted_at IS NULL AND cancel_requested_at IS NULL
        AND lease_owner = ${owner} AND attempt = ${attempt}
        AND lease_expires_at > clock_timestamp() FOR UPDATE`;
    if (!jobs[0]) throw Error('lease_lost');
    const runs = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM analysis_runs WHERE id = ${runId}::uuid AND job_id = ${jobs[0].id}::uuid
        AND status = 'running' AND cancel_requested_at IS NULL
        AND execution_binding->>'binding_sha256' = ${binding}
        AND execution_deadline > clock_timestamp() FOR UPDATE`;
    if (!runs[0]) throw Error('run_unavailable');
    return runId;
  }

  begin(key: string, digest: string): ReturnType<RunJournal['begin']> {
    return this.db.$transaction(async tx => {
      const id = await this.lock(tx);
      const [row] = await tx.$queryRaw<{ status: string; input_sha256: string; payload: {value?: unknown} | null }[]>`
        SELECT status, input_sha256, payload FROM analysis_step_results
        WHERE run_id = ${id}::uuid AND step_key = ${key} FOR UPDATE`;
      if (row) {
        if (row.input_sha256 !== digest) throw Error('input_changed');
        if (row.status === 'succeeded' && typeof row.payload?.value === 'string')
          return { status: 'replay' as const, value: row.payload.value };
        return { status: row.status === 'failed' ? 'failed' as const : 'unknown' as const };
      }
      const charged = await tx.$executeRaw`
        UPDATE analysis_runs SET model_calls_used = model_calls_used + 1
        WHERE id = ${id}::uuid AND model_calls_used < (execution_binding->>'max_model_calls')::int`;
      if (!charged) throw Error('budget_exhausted');
      await tx.$executeRaw`
        INSERT INTO analysis_step_results (run_id, step_key, input_sha256, status)
        VALUES (${id}::uuid, ${key}, ${digest}, 'started')`;
      return { status: 'new' as const };
    });
  }

  async complete(key: string, digest: string, value: string) {
    await this.db.$transaction(async tx => {
      const id = await this.lock(tx);
      const written = await tx.$executeRaw`
        UPDATE analysis_step_results SET status = 'succeeded',
          payload = jsonb_build_object('value', ${value}::text), completed_at = clock_timestamp()
        WHERE run_id = ${id}::uuid AND step_key = ${key}
          AND input_sha256 = ${digest} AND status = 'started'`;
      if (!written) throw Error('step_unavailable');
    });
  }
}
