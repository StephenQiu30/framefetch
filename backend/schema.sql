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

-- The code digest is replaced by a new connection digest on exchange.
CREATE TABLE browser_pairs (
    id uuid PRIMARY KEY,
    port integer NOT NULL CHECK (port BETWEEN 1 AND 65535),
    digest bytea NOT NULL UNIQUE CHECK (octet_length(digest) = 32),
    attempts integer NOT NULL CHECK (attempts BETWEEN 0 AND 5),
    expires_at timestamptz NOT NULL,
    connected_at timestamptz,
    revoked_at timestamptz
);

-- One fixed action: save a public, licensed local Framatube work.
CREATE TABLE browser_actions (
    id uuid PRIMARY KEY,
    pair_id uuid NOT NULL REFERENCES browser_pairs(id),
    work varchar NOT NULL CHECK (length(work) IN (22, 36)),
    boot_id uuid NOT NULL,
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
    job_id uuid UNIQUE REFERENCES downloads(id)
);
CREATE UNIQUE INDEX browser_actions_pending
    ON browser_actions (pair_id) WHERE job_id IS NULL;

COMMIT;
