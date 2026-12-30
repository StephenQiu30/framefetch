import type { PrismaClient } from '@prisma/client';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

export interface Reference {
  jobId: string;
  id: string;
  runNo: number;
  eventId: string;
  version: number;
}

export function parseReference(value: Buffer | null): Reference | null {
  if (!value || value.length > 512) return null;
  try {
    const encoded = value.toString('utf8');
    // The producer emits exactly ten ASCII member names. Reject duplicate keys
    // and non-canonical numeric encodings before JSON.parse can collapse them.
    if (encoded.match(/"\s*:/g)?.length !== 10 || encoded.includes('\\') ||
        /"\s*:\s*[-\d]+[.eE]/.test(encoded)) return null;
    const event = JSON.parse(encoded);
    if (!event || Object.keys(event).sort().join(',') !==
        'aggregate_id,event_id,event_type,occurred_at,payload,schema_version' ||
        event.schema_version !== 1 || event.event_type !== 'analysis.requested' ||
        typeof event.event_id !== 'string' || !uuid.test(event.event_id) ||
        typeof event.occurred_at !== 'string' || !utc.test(event.occurred_at) ||
        !Number.isFinite(Date.parse(event.occurred_at)) ||
        new Date(event.occurred_at).toISOString().slice(0, 19) !== event.occurred_at.slice(0, 19)) return null;
    const row = event.payload;
    if (!row || Object.keys(row).sort().join(',') !== 'job_id,run_id,run_no,version' ||
        row.job_id !== event.aggregate_id || !Number.isSafeInteger(row.version) || row.version < 0) return null;
    const { job_id, run_id, run_no } = row;
    if (typeof job_id !== 'string' || !uuid.test(job_id) ||
        typeof run_id !== 'string' || !uuid.test(run_id) ||
        !Number.isInteger(run_no) || run_no < 1 || run_no > 2147483647) return null;
    return { jobId: job_id, id: run_id, runNo: run_no, eventId: event.event_id, version: row.version };
  } catch { return null; }
}

export type Receipt = 'stale' | 'invalid' | 'queued' | 'expired' | 'pending' | 'terminal' | 'published';

// One snapshot. The original outbox entry can be in flight when Kafka delivers.
// Never wait for its published_at, which would make the sender depend on the consumer.
export async function inspect(db: Pick<PrismaClient, '$queryRaw'>, ref: Reference): Promise<Receipt> {
  const request = JSON.stringify({ job_id: ref.jobId, run_id: ref.id,
    run_no: ref.runNo, version: ref.version });
  const [row] = await db.$queryRaw<Array<{ state: Receipt }>>`
    SELECT CASE
      WHEN j.status IN ('cancelled','succeeded','failed') AND r.status = j.status THEN 'terminal'
      WHEN NOT EXISTS (
        SELECT 1 FROM outbox_events o WHERE o.id = ${ref.eventId}::uuid
          AND o.aggregate_type = 'analysis_job' AND o.aggregate_id = j.id
          AND o.event_type = 'analysis.requested' AND o.payload = ${request}::jsonb
      ) THEN 'invalid'
      WHEN j.status <> r.status THEN 'pending'
      WHEN j.status = 'running' AND j.stage = 'publishing' AND r.stage = 'publishing'
        AND EXISTS (
          SELECT 1 FROM analysis_report_versions v JOIN outbox_events o
            ON o.aggregate_type = 'analysis_report' AND o.aggregate_id = v.id
            AND o.event_type = 'analysis.report.publish.requested'
          WHERE v.run_id = r.id AND v.job_id = j.id
            AND o.payload->>'run_id' = r.id::text AND o.payload->>'job_id' = j.id::text
            AND o.payload->>'report_id' = v.id::text
        ) THEN 'published'
      WHEN j.status = 'running' AND j.stage IS DISTINCT FROM 'publishing'
        AND j.lease_expires_at <= CURRENT_TIMESTAMP THEN 'expired'
      WHEN j.status = 'queued' AND NOT EXISTS (
        SELECT 1 FROM analysis_step_results s WHERE s.run_id = r.id AND s.status = 'started'
      ) THEN 'queued'
      ELSE 'pending'
    END AS state
    FROM analysis_jobs j JOIN analysis_runs r ON r.id = j.active_run_id AND r.job_id = j.id
    WHERE j.id = ${ref.jobId}::uuid AND r.id = ${ref.id}::uuid AND r.run_no = ${ref.runNo}
      AND j.deleted_at IS NULL AND j.cancel_requested_at IS NULL AND r.cancel_requested_at IS NULL
  `;
  return row?.state ?? 'stale';
}
