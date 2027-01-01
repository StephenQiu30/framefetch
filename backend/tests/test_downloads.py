"""Transaction, isolation and delivery checks using a rolled back test scope."""

import asyncio
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import Mock

import httpx
import pytest
from direct_x import sample_post
from sqlalchemy import select

from app.config import Limits
from app.downloads import executor as worker
from app.downloads import service as tasks
from app.downloads.models import Job
from app.main import app
from app.media import pipeline as media
from app.media import sources
from app.shared import storage
from app.shared.outbox import Event

LINK = "https://example.org/video"


@pytest.mark.parametrize(
    "url",
    [
        "file:///tmp/foo",
        "http://localhost",
        "http://[::1]",
        "http://169.254.169.254",
        "https://user:pwd@example.org",
        "http://127.0.0.1",
        "https://x.com/name/status/123?access_token=sentinel",
        "https://example.org/file.mp4?X-Amz-Signature=sentinel",
        "https://example.org/?%74oken=sentinel",
        "https://example.org/#route?session_id=sentinel",
        "https://video.twimg.com/file.mp4",
        "https://www.xiaohongshu.com/explore/abc?xsec_token=sentinel",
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
            assert "sentinel" not in response.text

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
    assert tasks.claim(job, first) == (LINK, None)
    assert tasks.claim(job, first) is None
    with session.begin() as db:
        db.get(Job, job).deadline = datetime.now(UTC) - timedelta(seconds=5)
    tasks.recover()
    current = tasks.lookup(job).event_id
    assert first != current and tasks.claim(job, first) is None
    assert tasks.claim(job, current) == (LINK, None)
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
    for _ in range(Limits().max_retries + 1):
        event = tasks.lookup(job).event_id
        expected = tasks.lookup(job).selection
        claim = tasks.claim(job, event)
        assert claim == (LINK, expected)
        worker.execute(job, event, *claim)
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


def test_file_receipt_and_unavailable_object(session, monkeypatch):
    """Serving errors never revoke a committed result or expose private keys."""
    from io import BytesIO
    from uuid import UUID, uuid4

    from botocore.response import StreamingBody

    async def request():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://localhost"
        ) as api:
            path = "/api/downloads"
            assert (await api.get(f"{path}/{uuid4()}")).status_code == 404
            response = await api.post(path, json={"url": LINK})
            assert response.status_code == 202
            job = UUID(response.json()["id"])
            path = f"{path}/{job}"
            file = path + "/file"
            assert (await api.get(file)).status_code == 409
            event = tasks.lookup(job).event_id
            assert tasks.claim(job, event) == (LINK, None)
            tasks.finish(
                job,
                event,
                result={
                    "key": "private-key",
                    "size": 3,
                    "stored_size": 3,
                    "duration": 5.0,
                    "height": 360,
                    "width": 640,
                    "sha256": "digest",
                    "stored_sha256": "digest",
                },
            )
            monkeypatch.setattr(
                storage, "read", lambda _: StreamingBody(BytesIO(b"abc"), 3)
            )
            received = await api.get(file)
            assert received.content == b"abc"
            assert received.headers["content-type"] == "video/mp4"

            def unavailable(_):
                raise storage.StorageError

            monkeypatch.setattr(storage, "read", unavailable)
            assert (await api.get(file)).status_code == 503
            current = await api.get(path)
            assert current.json()["status"] == "completed"
            assert current.json()["delivery"] is None
            assert (
                "private-key" not in current.text and LINK not in current.text
            )

    asyncio.run(request())


def test_ephemeral_fields_never_reach_durable_or_public_results(
    session, monkeypatch, caplog
):
    """Run the real task boundary with synthetic credentials, never a network."""
    import json
    from contextlib import nullcontext
    from pathlib import Path
    from unittest.mock import Mock

    from app.downloads.router import status
    from app.runtime import relay

    marker = "sensitive-test-marker"
    track = {
        "protocol": "https",
        "ext": "mp4",
        "vcodec": "avc1",
        "acodec": "aac",
        "url": LINK + "?token=" + marker,
        "http_headers": {"Authorization": marker},
    }
    client = Mock()
    client.extract_info.return_value = {
        "extractor": "example",
        "id": "test",
        "availability": "public",
        "duration": 30,
        "formats": [track],
        "raw": marker,
    }
    job_id = tasks.submit(LINK)
    event_id = tasks.lookup(job_id).event_id
    assert tasks.claim(job_id, event_id) == (LINK, None)

    def child(args, **kwargs):
        source, path, limit, selection = json.loads(kwargs["input"])
        assert set(kwargs["env"]) == {
            "PATH",
            "ALLOW_FAKE_DNS",
            "XDG_CACHE_HOME",
        }
        assert Path(kwargs["env"]["XDG_CACHE_HOME"]) == Path(path).parent
        if isinstance(source, str):
            reply = media.resolve(client, source, limit, selection)
        else:
            assert (
                source["tracks"][0]["http_headers"]["Authorization"] == marker
            )
            reply = {**media.classify(Exception(marker)), "stage": "download"}
        return SimpleNamespace(stdout=json.dumps(reply))

    monkeypatch.setattr(worker.subprocess, "run", child)
    worker.execute(job_id, event_id, LINK)
    snapshot = status(job_id)
    assert snapshot.error == "extractor_broken"
    assert marker not in snapshot.model_dump_json() + caplog.text
    with session() as db:
        job = db.get(Job, job_id)
        event = db.get(Event, event_id)
        assert job.selection
        assert marker not in str(vars(job)) + str(vars(event))
        # Give the relay only this fixture's event, never another pending row.
        scoped = Mock()
        scoped.scalar.return_value = event
        sender = SimpleNamespace(begin=lambda: nullcontext(scoped))
        monkeypatch.setattr(relay, "sessions", lambda: sender)
        producer = Mock()
        relay.publish(producer, "test")
        fields = producer.produce.call_args.kwargs
        assert (fields["key"], fields["value"]) == (str(job_id), str(event_id))
        assert marker not in str(producer.produce.call_args)


@pytest.mark.parametrize(
    "url,expected",
    [
        ("https://www.douyin.com/video/123", "network_blocked"),
        ("https://youtu.be/YE7VzlLtp-4", "challenge"),
    ],
)
def test_diagnostic_stops_without_retry_or_secret(
    session, monkeypatch, caplog, capsys, tmp_path, url, expected
):
    """Pass real extraction errors through the transaction and API boundary."""
    from yt_dlp import YoutubeDL
    from yt_dlp.utils import DownloadError

    from app.downloads.router import status
    from app.media.adapters import youtube

    marker = "diagnostic-sentinel"

    def extract(self, link, download):
        if link.startswith("https://www.douyin.com"):
            self.report_warning(
                "Failed to download web detail JSON: HTTP Error 403 " + marker
            )
            raise DownloadError("Fresh cookies needed " + marker)
        raise DownloadError("Sign in to confirm you're not a bot " + marker)

    monkeypatch.setattr(youtube, "runtime_ready", lambda _: True)
    monkeypatch.setattr(YoutubeDL, "extract_info", extract)
    job_id = tasks.submit(url)
    event_id = tasks.lookup(job_id).event_id
    assert tasks.claim(job_id, event_id) == (url, None)
    failure = media.process(url, tmp_path / "unused", 1024)
    tasks.finish(job_id, event_id, **failure)
    snapshot = status(job_id)
    assert snapshot.status == "failed" and snapshot.retries == 0
    assert snapshot.error == expected and snapshot.result is None
    assert snapshot.model_dump()["failures"] == [
        {"stage": "resolve", "reason": expected}
    ]
    assert marker not in snapshot.model_dump_json() + caplog.text
    assert marker not in repr(capsys.readouterr())
    with session() as db:
        job = db.get(Job, job_id)
        events = db.scalars(select(Event).where(Event.job_id == job_id)).all()
        assert len(events) == 1 and events[0].id == event_id
        assert marker not in str(vars(job)) + str(vars(events[0]))


def test_unknown_lookup_cost_stops_redelivery(session, monkeypatch, tmp_path):
    """A recorded ambiguous lookup must not enqueue a second read."""
    post = sample_post("341")
    post.lookup = Mock(side_effect=TimeoutError("private-sentinel"))
    sites = media.adapters.registry(Mock())
    sites.adapters["twitter"] = post
    monkeypatch.setattr(media.adapters, "registry", lambda _: sites)
    job = tasks.submit("https://x.com/i/web/status/341")
    event = tasks.lookup(job).event_id
    for _ in range(2):
        if claim := tasks.claim(job, event):
            failure = media.process(claim[0], tmp_path / "unused", 1024)
            tasks.finish(job, event, **failure)
    post.lookup.assert_called_once_with("341")
    final = tasks.lookup(job)
    assert final.status == "failed" and final.error == "resolve_failed"
    assert final.retries == 0 and final.result is None
    with session() as db:
        assert db.scalars(
            select(Event.id).where(Event.job_id == job)
        ).all() == [event]


def test_post_locator_is_the_only_saved_input(session):
    """The transient share query and account must never reach durable rows."""
    from uuid import UUID

    async def submit():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://localhost"
        ) as api:
            response = await api.post(
                "/api/downloads",
                json={
                    "url": "https://twitter.com/name/status/123/video/2?t=sentinel"
                },
            )
            assert response.status_code == 202
            return UUID(response.json()["id"])

    job_id = asyncio.run(submit())
    with session() as db:
        job = db.get(Job, job_id)
        event = db.get(Event, job.event_id)
        assert job.url == "https://x.com/i/web/status/123/video/2"
        assert "sentinel" not in str(vars(job)) + str(vars(event))
