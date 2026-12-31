"""Transaction, isolation and delivery checks using a rolled back test scope."""

import asyncio
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app import media, sources, storage, tasks, worker
from app.db import Event, Job, engine
from app.main import app

LINK = "https://example.org/video"


@pytest.fixture
def session(monkeypatch):
    """Never expose fixture messages to a running relay."""
    with engine.connect() as conn:
        tx = conn.begin()
        sessions = sessionmaker(
            conn,
            expire_on_commit=False,
            join_transaction_mode="create_savepoint",
        )
        monkeypatch.setattr(tasks, "Session", sessions)
        try:
            yield sessions
        finally:
            tx.rollback()


@pytest.mark.parametrize(
    "url",
    [
        "file:///tmp/foo",
        "http://localhost",
        "http://[::1]",
        "http://169.254.169.254",
        "https://user:pwd@example.org",
        "http://127.0.0.1",
    ],
)
def test_invalid_link_is_redacted(url):
    async def request():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://localhost"
        ) as api:
            response = await api.post("/api/downloads", json={"url": url})
            assert response.status_code == 422
            assert url not in response.text

    asyncio.run(request())


def test_private_redirect():
    with pytest.raises(PermissionError):
        sources.guard("socket.connect", (None, ("10.1.0.1", 80)))


def test_rollback(session, monkeypatch):
    original = tasks._enqueue
    ids = []

    def interrupt(db, job):
        original(db, job)
        db.flush()
        ids.append(job.id)
        raise RuntimeError

    monkeypatch.setattr(tasks, "_enqueue", interrupt)
    with pytest.raises(RuntimeError):
        tasks.submit(LINK)
    assert tasks.lookup(ids[0]) is None
    with session() as db:
        assert db.scalar(select(Event).where(Event.job_id == ids[0])) is None


def test_redelivery_and_late_result(session):
    job = tasks.submit(LINK)
    first = tasks.lookup(job).event_id
    assert tasks.claim(job, first) == LINK
    assert tasks.claim(job, first) is None
    with session.begin() as db:
        db.get(Job, job).deadline = datetime.now(UTC) - timedelta(seconds=5)
    tasks.recover()
    current = tasks.lookup(job).event_id
    assert first != current and tasks.claim(job, first) is None
    assert tasks.claim(job, current) == LINK
    tasks.finish(job, first, error="late")
    assert tasks.lookup(job).status == "running"
    tasks.finish(
        job,
        current,
        result={
            "key": "a",
            "size": 1,
            "stored_size": 1,
            "sha256": "a",
            "stored_sha256": "b",
        },
    )
    assert tasks.lookup(job).status == "failed"
    assert tasks.lookup(job).result is None


def test_storage_failure_has_bounded_retries(session, monkeypatch):
    def unavailable(*args):
        raise storage.StorageError

    monkeypatch.setattr(
        worker.subprocess,
        "run",
        lambda *a, **k: SimpleNamespace(stdout='{"fingerprint":"fake"}'),
    )
    monkeypatch.setattr(storage, "store", unavailable)
    job = tasks.submit(LINK)
    for _ in range(tasks.settings.max_retries + 1):
        event = tasks.lookup(job).event_id
        assert tasks.claim(job, event) == LINK
        worker.execute(job, event, LINK)
    final = tasks.lookup(job)
    assert final.status == "failed" and final.error == "storage_failed"
    assert final.result is None


@pytest.mark.parametrize(
    "info",
    [
        {"entries": [{}, {}]},
        {"is_live": True},
        {"has_drm": True},
        {"availability": "private"},
        {"duration": None},
    ],
)
def test_unsupported_media(info):
    with pytest.raises(media.Rejected):
        media.resolve(
            SimpleNamespace(extract_info=lambda *_args, **_kwargs: info), LINK
        )


def test_retry_cannot_replace_work(session):
    job = tasks.submit(LINK)
    first = tasks.lookup(job).event_id
    tasks.claim(job, first)
    assert tasks.bind(job, first, "digest")
    tasks.finish(
        job, first, error="transient", stage="download", retryable=True
    )
    second = tasks.lookup(job).event_id
    tasks.claim(job, second)
    assert not tasks.bind(job, first, "stale")
    assert not tasks.bind(job, second, "different")
    assert tasks.lookup(job).error == "context_changed"


def test_expiry_refresh_only_once(session):
    job = tasks.submit(LINK)
    for _ in range(2):
        event = tasks.lookup(job).event_id
        tasks.claim(job, event)
        assert tasks.bind(job, event, "same")
        tasks.finish(
            job,
            event,
            error="address_expired",
            stage="download",
            retryable=True,
        )
    final = tasks.lookup(job)
    assert final.status == "failed" and final.retries == 1
    assert len(final.failures) == 2


def test_no_retry_past_deadline(session):
    job = tasks.submit(LINK)
    event = tasks.lookup(job).event_id
    tasks.claim(job, event)
    tasks.finish(
        job,
        event,
        error="rate_limited",
        stage="resolve",
        retryable=True,
        delay=99999,
    )
    assert tasks.lookup(job).status == "failed"
