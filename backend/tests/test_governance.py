"""Governance regressions for retry bounds, lock scopes, routing and modules."""

import ast
import hashlib
import subprocess
import threading
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

from app.config import DEFAULT_MAX_BYTES, ImportSettings, Limits
from app.downloads import executor as download_executor
from app.downloads import service as downloads
from app.downloads.models import Job
from app.imports import service as imports
from app.imports.models import VideoImport
from app.runtime import relay, worker
from app.shared import storage
from app.shared.outbox import Event


def test_normal_retry_is_not_blocked_by_remaining_single_attempt_lease(
    monkeypatch,
):
    """AC-GOV-01: ordinary retries depend on timeout budget, not attempt lease."""
    now = datetime(2027, 1, 1, 12, 0, tzinfo=UTC)
    job = Job(
        id=uuid4(),
        url="https://example.org/video",
        status="running",
        event_id=uuid4(),
        deadline=now + timedelta(seconds=1),
        retries=0,
        selection=None,
        failures=None,
        error=None,
        result=None,
    )
    db = Mock()
    db.scalar.return_value = now
    monkeypatch.setattr(
        downloads,
        "limits",
        lambda: Limits(
            _env_file=None, timeout_seconds=600, max_retries=2, max_bytes=1024
        ),
    )

    downloads._fail(
        db,
        job,
        "transient",
        retryable=True,
        stage="storage",
        delay=30,
        auth_deadline=None,
    )
    assert job.status == "queued"
    assert job.retries == 1

    # Paired consent expiry still blocks retries past auth_deadline.
    job.status = "running"
    job.deadline = now + timedelta(seconds=10)
    downloads._fail(
        db,
        job,
        "rate_limited",
        retryable=True,
        stage="resolve",
        delay=30,
        auth_deadline=now + timedelta(seconds=15),
    )
    assert job.status == "failed"
    assert job.retries == 1


def test_import_receive_writes_object_outside_db_transaction(monkeypatch):
    """AC-GOV-02: put_chunk must run between two short transactions, never inside."""
    owner = b"x" * 32
    payload = b"abcd"
    digest = hashlib.sha256(payload).hexdigest()
    now = datetime(2027, 1, 1, 12, 0, tzinfo=UTC)
    item = VideoImport(
        id=uuid4(),
        owner=owner,
        fingerprint=b"f" * 32,
        size=4,
        parts=[digest],
        received=0,
        confirmed_at=now,
        status="uploading",
        event_id=None,
        deadline=now + timedelta(hours=1),
        error=None,
        result=None,
        cleanup=False,
    )
    active_tx = False
    locks: list[bool] = []
    tx_state_during_put: list[bool] = []

    class FakeSession:
        def scalar(self, *_args, **_kwargs):
            return now

        def add(self, _obj):
            pass

    @contextmanager
    def begin():
        nonlocal active_tx
        active_tx = True
        try:
            yield FakeSession()
        finally:
            active_tx = False

    monkeypatch.setattr(
        imports, "sessions", lambda: SimpleNamespace(begin=begin)
    )
    monkeypatch.setattr(imports, "PART_BYTES", 4)

    def fake_owned(_db, _owner, _item_id, *, lock=False):
        locks.append(lock)
        return item

    def fake_put(key, data):
        assert key == imports.chunk_key(item.id, 0)
        assert data == payload
        tx_state_during_put.append(active_tx)

    monkeypatch.setattr(imports, "_owned", fake_owned)
    monkeypatch.setattr(storage, "put_chunk", fake_put)

    updated = imports.receive(owner, item.id, 0, payload)
    assert updated.received == 1
    assert updated.status == "queued"
    assert locks == [False, True]
    assert tx_state_during_put == [False]


def test_relay_emits_target_header_and_flushes_on_stop(monkeypatch):
    """AC-GOV-02 & AC-GOV-03: relay sets target header and exits cleanly."""
    import_id = uuid4()
    event_id = uuid4()
    event = Event(id=event_id, job_id=None, import_id=import_id)
    db = Mock()
    db.scalar.return_value = event

    @contextmanager
    def begin():
        yield db

    monkeypatch.setattr(relay, "sessions", lambda: SimpleNamespace(begin=begin))
    producer = Mock()

    def deliver(_topic, **kwargs):
        kwargs["on_delivery"](None, None)

    producer.produce.side_effect = deliver
    assert relay.publish(producer, "downloads") is True
    kwargs = producer.produce.call_args.kwargs
    assert kwargs["key"] == str(import_id)
    assert kwargs["value"] == str(event_id)
    assert kwargs["headers"] == [("target", "import")]

    # Graceful shutdown flushes producer before returning.
    stop = threading.Event()
    calls = 0

    def publish_once(_prod, _topic):
        nonlocal calls
        calls += 1
        stop.set()
        return False

    fake_producer = Mock()
    monkeypatch.setattr(
        relay,
        "BrokerSettings",
        lambda: SimpleNamespace(kafka="kafka:9092", kafka_topic="downloads"),
    )
    monkeypatch.setattr(relay, "check_database", lambda: None)
    monkeypatch.setattr(relay, "Producer", lambda _cfg: fake_producer)
    monkeypatch.setattr(relay, "publish", publish_once)

    relay.run(stop=stop)
    assert calls == 1
    fake_producer.flush.assert_called_once_with(6)


def test_worker_dispatches_by_header_and_falls_back_for_legacy(monkeypatch):
    """AC-GOV-03: target header routes directly without probing other domains."""
    dl_claim = Mock(return_value=("https://example.org/v", None))
    imp_claim = Mock(return_value=SimpleNamespace(id=uuid4()))
    monkeypatch.setattr(worker.downloads, "claim", dl_claim)
    monkeypatch.setattr(worker.imports, "claim", imp_claim)

    rid, eid = uuid4(), uuid4()
    assert worker.extract_target([("target", b"import")]) == "import"
    assert worker.extract_target(None) is None

    claim, item = worker.dispatch_claim("import", rid, eid, 600)
    assert claim is None and item is not None
    dl_claim.assert_not_called()
    imp_claim.assert_called_once_with(rid, eid, 600)

    dl_claim.reset_mock()
    imp_claim.reset_mock()
    claim, item = worker.dispatch_claim("download", rid, eid, 600)
    assert claim is not None and item is None
    dl_claim.assert_called_once_with(rid, eid)
    imp_claim.assert_not_called()

    # Events without an explicit valid target header are rejected without probing.
    dl_claim.reset_mock()
    imp_claim.reset_mock()
    claim, item = worker.dispatch_claim(None, rid, eid, 600)
    assert claim is None and item is None
    dl_claim.assert_not_called()
    imp_claim.assert_not_called()


def test_subprocess_failure_logs_redacted_diagnostics(monkeypatch, caplog):
    """AC-GOV-02 & NFR-GOV-01: log stage and exit code, never URLs or secrets."""
    secret_url = "https://example.org/video?token=top-secret-value"
    finished = Mock()
    monkeypatch.setattr(
        download_executor,
        "limits",
        lambda: Limits(
            _env_file=None, timeout_seconds=60, max_retries=1, max_bytes=1024
        ),
    )
    monkeypatch.setattr(download_executor.downloads, "finish", finished)

    def fail(*_args, **_kwargs):
        raise subprocess.CalledProcessError(returncode=137, cmd=["python"])

    monkeypatch.setattr(download_executor.subprocess, "run", fail)
    with caplog.at_level("WARNING"):
        download_executor.execute(uuid4(), uuid4(), secret_url)
    assert "code=137" in caplog.text
    assert "stage=resolve" in caplog.text
    assert "top-secret-value" not in caplog.text
    assert secret_url not in caplog.text
    finished.assert_called_once()


def test_maintenance_loop_isolates_storage_errors(monkeypatch):
    """AC-GOV-02: maintenance handles deferred cleanup without crashing."""
    recovered = Mock()
    monkeypatch.setattr(worker.downloads, "recover", recovered)
    monkeypatch.setattr(
        worker.imports, "maintain", Mock(side_effect=storage.StorageError)
    )
    next_cleanup = worker.maintain_once(0.0, 10.0)
    recovered.assert_called_once()
    assert next_cleanup == 15.0


def test_shared_max_bytes_default_and_schema_partial_indexes():
    """AC-GOV-03 & AC-GOV-04: aligned limits and required partial indexes."""
    assert (
        ImportSettings(_env_file=None).max_bytes
        == Limits(_env_file=None, timeout_seconds=10, max_retries=0).max_bytes
        == DEFAULT_MAX_BYTES
    )
    schema = (Path(__file__).resolve().parents[1] / "schema.sql").read_text()
    assert "downloads_running_deadline" in schema
    assert "WHERE status = 'running'" in schema
    assert "outbox_pending_available" in schema
    assert "WHERE published IS NULL" in schema


def test_module_dependency_boundaries():
    """AC-GOV-05: enforce clean domain isolation in app/."""
    app_root = Path(__file__).resolve().parents[1] / "app"
    forbidden = {
        "media": (
            "app.shared",
            "app.downloads",
            "app.imports",
            "app.pairing",
            "app.runtime",
            "fastapi",
        ),
        "imports": ("app.downloads", "app.pairing", "app.runtime"),
        "shared": (
            "app.downloads.router",
            "app.imports.router",
            "app.pairing.router",
            "app.runtime",
        ),
    }
    for domain, disallowed in forbidden.items():
        for py in (app_root / domain).rglob("*.py"):
            tree = ast.parse(py.read_text())
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    names = [alias.name for alias in node.names]
                elif isinstance(node, ast.ImportFrom) and node.module:
                    names = [node.module]
                else:
                    continue
                for name in names:
                    assert not name.startswith(disallowed), (
                        f"{py.relative_to(app_root)} must not import {name}"
                    )
