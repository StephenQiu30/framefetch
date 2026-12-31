-- PostgreSQL bootstrap for an empty data directory only.
BEGIN;

CREATE TABLE downloads (
    id uuid PRIMARY KEY,
    url varchar NOT NULL,
    status varchar NOT NULL,
    event_id uuid NOT NULL,
    deadline timestamptz,
    retries integer NOT NULL,
    error varchar,
    result jsonb,
    selection varchar,
    failures jsonb,
    CONSTRAINT downloads_check CHECK ((status = 'completed') = (result IS NOT NULL)),
    CONSTRAINT downloads_check1 CHECK ((status = 'running') = (deadline IS NOT NULL)),
    CONSTRAINT downloads_status_check CHECK (status IN ('queued', 'running', 'completed', 'failed'))
);

CREATE TABLE outbox (
    id uuid PRIMARY KEY,
    job_id uuid NOT NULL REFERENCES downloads(id),
    available timestamptz NOT NULL DEFAULT now(),
    published timestamptz
);

COMMIT;
