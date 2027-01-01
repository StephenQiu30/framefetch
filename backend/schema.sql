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
CREATE INDEX downloads_running_deadline
    ON downloads (deadline) WHERE status = 'running';

-- Only the owner's digest and chunk digests cross the upload boundary.
CREATE TABLE video_imports (
    id uuid PRIMARY KEY,
    owner bytea NOT NULL CHECK (octet_length(owner) = 32),
    fingerprint bytea CHECK (octet_length(fingerprint) = 32),
    size bigint NOT NULL CHECK (size > 0),
    parts jsonb NOT NULL,
    received integer NOT NULL CHECK (received BETWEEN 0 AND jsonb_array_length(parts)),
    confirmed_at timestamptz NOT NULL,
    status varchar NOT NULL CHECK (status IN ('uploading', 'queued', 'checking', 'ready', 'failed', 'cancelled')),
    event_id uuid,
    deadline timestamptz,
    error varchar,
    result jsonb,
    cleanup boolean NOT NULL,
    CONSTRAINT video_imports_result CHECK ((status = 'ready') = (result IS NOT NULL)),
    CONSTRAINT video_imports_manifest CHECK (
        (status = 'cancelled' AND fingerprint IS NULL AND parts = '[]'::jsonb) OR
        (status <> 'cancelled' AND fingerprint IS NOT NULL AND jsonb_array_length(parts) BETWEEN 1 AND 2048)),
    CONSTRAINT video_imports_lease CHECK (
        CASE WHEN status IN ('uploading', 'checking') THEN deadline IS NOT NULL
             ELSE cleanup OR deadline IS NULL END),
    CONSTRAINT video_imports_complete CHECK (status NOT IN ('queued','checking','ready') OR
        (event_id IS NOT NULL AND received = jsonb_array_length(parts)))
);
CREATE UNIQUE INDEX video_imports_active ON video_imports (owner, fingerprint)
    WHERE status NOT IN ('failed', 'cancelled');
CREATE INDEX video_imports_expiry ON video_imports (deadline) WHERE deadline IS NOT NULL;

CREATE TABLE outbox (
    id uuid PRIMARY KEY,
    job_id uuid REFERENCES downloads(id),
    import_id uuid REFERENCES video_imports(id),
    CONSTRAINT outbox_target CHECK (num_nonnulls(job_id, import_id) = 1),
    available timestamptz NOT NULL DEFAULT now(),
    published timestamptz
);
CREATE INDEX outbox_pending_available
    ON outbox (available) WHERE published IS NULL;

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
