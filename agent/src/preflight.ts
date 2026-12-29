import type { PrismaClient } from '@prisma/client';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function parseReference(value: Buffer | null) {
  if (!value || value.length > 512) return null;
  try {
    const event = JSON.parse(value.toString('utf8'));
    if (!event || Object.keys(event).sort().join(',') !==
        'aggregate_id,event_id,event_type,occurred_at,payload,schema_version' ||
        event.schema_version !== 1 || event.event_type !== 'analysis.requested' ||
        typeof event.event_id !== 'string' || !uuid.test(event.event_id) ||
        !Number.isFinite(Date.parse(event.occurred_at))) return null;
    const row = event.payload;
    if (!row || Object.keys(row).sort().join(',') !== 'job_id,run_id,run_no,version' ||
        row.job_id !== event.aggregate_id || !Number.isSafeInteger(row.version) || row.version < 0) return null;
    const { job_id, run_id, run_no } = row;
    if (typeof job_id !== 'string' || !uuid.test(job_id) ||
        typeof run_id !== 'string' || !uuid.test(run_id) ||
        !Number.isInteger(run_no) || run_no < 1 || run_no > 2147483647) return null;
    return { jobId: job_id as string, id: run_id as string, runNo: run_no as number };
  } catch { return null; }
}

export async function inspect(db: Pick<PrismaClient, 'analysisRun'>, value: Buffer | null) {
  const ref = parseReference(value);
  if (!ref) return 'invalid';
  const run = await db.analysisRun.findFirst({
    where: { ...ref, cancelled: null, job: {
      activeRunId: ref.id, deleted: null, cancelled: null,
    } },
    select: { status: true, job: { select: { status: true } },
      steps: { where: { status: 'started' }, select: { status: true }, take: 1 } },
  });
  if (!run) return 'stale';
  if (run.steps.length) return 'unconfirmed';
  return run.status === 'queued' && run.job.status === 'queued' ? 'queued' : 'inactive';
}
