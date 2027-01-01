"""Private file ownership, resume and registration on a rolled-back database."""

import asyncio
import hashlib
import io
import secrets
import subprocess
import time
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import httpx
import pytest
from botocore.response import StreamingBody
from pydantic import ValidationError
from sqlalchemy import event, func, select
from sqlalchemy.orm import with_loader_criteria

from app.config import ImportSettings
from app.downloads import service as tasks
from app.imports import executor as worker
from app.imports import router
from app.imports import service as imports
from app.imports.models import VideoImport
from app.main import app
from app.media.contracts import Rejected
from app.media.verification import inspect_import, verify
from app.shared import storage
from app.shared.outbox import Event

BASE = "/api/imports"
BINARY = "application/octet-stream"


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def manifest(data: bytes = b"abcdefgh") -> dict:
    step = imports.PART_BYTES
    return {
        "id": str(uuid4()),
        "size": len(data),
        "parts": [
            digest(data[i : i + step]) for i in range(0, len(data), step)
        ],
        "confirmed": True,
    }


@pytest.fixture
def objects(monkeypatch, session):
    """No test touches MinIO or a running relay."""

    # The fake store has no objects for imports from earlier transactions.
    @event.listens_for(session, "do_orm_execute")
    def isolate_imports(state):
        if state.is_select:
            state.statement = state.statement.options(
                with_loader_criteria(
                    VideoImport,
                    VideoImport.confirmed_at >= func.transaction_timestamp(),
                )
            )

    files = {}
    monkeypatch.setattr(imports, "sessions", lambda: session)
    monkeypatch.setattr(imports, "PART_BYTES", 4)
    monkeypatch.setattr(storage, "put_chunk", files.__setitem__)
    monkeypatch.setattr(
        storage,
        "read",
        lambda key: StreamingBody(io.BytesIO(files[key]), len(files[key])),
    )
    monkeypatch.setattr(
        storage, "discard", lambda keys: [files.pop(k, None) for k in keys]
    )
    return files


@pytest.fixture
def api(monkeypatch, objects):
    key = secrets.token_hex(32)
    settings = ImportSettings(
        _env_file=None,
        framefetch_import_key=key,
        max_bytes=12,
        import_quota_bytes=10,
    )
    monkeypatch.setattr(router, "settings", lambda: settings)

    def request(method="GET", path="", **options):
        headers = {
            "Authorization": "Bearer " + key,
            **options.pop("headers", {}),
        }
        if method == "PUT":
            headers.setdefault("Content-Type", BINARY)

        async def send():
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://localhost",
            ) as client:
                return await client.request(
                    method, BASE + path, headers=headers, **options
                )

        return asyncio.run(send())

    return request


def test_empty_key_disables_even_when_dotenv_has_a_key(monkeypatch, tmp_path):
    env = tmp_path / ".env"
    env.write_text("FRAMEFETCH_IMPORT_KEY=" + secrets.token_hex(32))
    monkeypatch.setenv("FRAMEFETCH_IMPORT_KEY", "")
    assert ImportSettings(_env_file=env).framefetch_import_key is None
    for invalid in ("short", "with spaces" * 5, "非" * 32):
        monkeypatch.setenv("FRAMEFETCH_IMPORT_KEY", invalid)
        with pytest.raises(ValidationError) as error:
            ImportSettings(_env_file=env)
        assert invalid not in str(error.value)


def test_private_routes_are_opt_in_and_server_only(api, monkeypatch):
    assert api().headers["cache-control"] == "private, no-store"
    for headers in (
        {"Authorization": ""},
        {"Authorization": "Bearer sentinel"},
        {"Origin": "http://localhost"},
        {"Cookie": "sentinel"},
        {"Content-Encoding": "gzip"},
    ):
        assert api(headers=headers).status_code == 403
    assert api(path="?extra=1").status_code == 403
    assert BASE not in str(app.openapi())
    disabled = ImportSettings(_env_file=None, framefetch_import_key=None)
    monkeypatch.setattr(router, "settings", lambda: disabled)
    assert api().status_code == 404


def test_reject_before_reservation(api, objects):
    for extra in (
        {"confirmed": False},
        {"confirmed": 1},
        {"size": True},
        {"filename": "sentinel.mp4"},
        {"url": "https://example.org/sentinel"},
        {"parts": ["sentinel"]},
        {"parts": [digest(b"x")]},
    ):
        response = api("POST", json={**manifest(), **extra})
        assert response.status_code == 422 and "sentinel" not in response.text
    assert api("POST", content=b"zip").status_code == 415
    assert api("POST", json=manifest(b"a" * 13)).status_code == 413
    assert api("POST", json={"data": "a" * 165000}).status_code == 413
    assert api("POST", json=manifest(b"a" * 11)).status_code == 507
    assert api().json()["items"] == [] and not objects


def test_resume_preserves_quota_and_enqueues_once(session, api, objects):
    data = manifest()
    path = "/" + data["id"]
    item_id = UUID(data["id"])
    first = api("POST", json=data).json()
    assert first["status"] == "uploading"
    assert api("POST", json=data).json() == first
    assert api("POST", json=manifest()).json() == first
    assert api("POST", json=manifest(b"xyz")).status_code == 507
    changed = {**manifest(b"something"), "id": data["id"]}
    assert api("POST", json=changed).status_code == 409
    assert api().json()["available_bytes"] == 2
    assert api(path=path + "/file").status_code == 409
    for index, body, code in (
        (1, b"efgh", 409),
        (0, b"bad", 409),
        (0, b"xxxx", 409),
        (0, b"12345", 413),
        (-1, b"abcd", 409),
    ):
        response = api("PUT", path + "/parts/" + str(index), content=body)
        assert response.status_code == code
    assert not objects
    for index, body in enumerate((b"abcd", b"efgh")):
        for _ in range(2):
            sent = api("PUT", path + "/parts/" + str(index), content=body)
            assert sent.json()["received"] == index + 1
        assert api("POST", json=manifest()).json() == sent.json()
    assert sent.json()["status"] == "queued" and len(objects) == 2
    with session() as db:
        event = db.scalars(
            select(Event).where(Event.import_id == item_id)
        ).one()
        assert event.job_id is None and event.published is None
    assert imports.claim(item_id, uuid4(), 10) is None
    item = imports.claim(item_id, event.id, 10)
    assert item.status == "checking" and item.deadline
    assert imports.claim(item_id, event.id, 10) is None
    assert tasks.lookup(item_id) is None
    other = secrets.token_bytes(32)
    assert imports.inventory(other) == (0, [])
    with pytest.raises(LookupError):
        imports.receive(other, item_id, 0, b"abcd")
    with pytest.raises(LookupError):
        imports.cancel(other, item_id)
    with pytest.raises(imports.Conflict):
        imports.start(other, item_id, data["size"], data["parts"], 100)


def claimed(data: bytes):
    owner = secrets.token_bytes(32)
    parts = manifest(data)["parts"]
    item = imports.start(owner, uuid4(), len(data), parts, len(data))
    step = imports.PART_BYTES
    for i in range(len(parts)):
        item = imports.receive(
            owner, item.id, i, data[i * step : (i + 1) * step]
        )
    return imports.claim(item.id, item.event_id, 30)


def test_staging_failure_does_not_advance(session, api, monkeypatch):
    data = manifest(b"abcd")
    api("POST", json=data)

    def interrupted(*_):
        raise storage.StorageError

    monkeypatch.setattr(storage, "put_chunk", interrupted)
    res = api("PUT", "/" + data["id"] + "/parts/0", content=b"abcd")
    assert res.status_code == 503
    assert api().json()["items"][0]["received"] == 0
    with session() as db:
        assert (
            db.scalar(select(Event).where(Event.import_id == UUID(data["id"])))
            is None
        )


def test_cancelled_writer_cannot_recreate_a_file(session, objects):
    item = claimed(b"abcd")
    key = imports.file_key(item.id, item.event_id)
    imports.cancel(item.owner, item.id)
    imports.maintain()
    assert objects and imports.inventory(item.owner) == (0, [])
    objects[key] = b"late"
    imports.finish(item.id, item.event_id, result={"key": key})
    imports.maintain()
    assert not objects
    with session() as db:
        row = db.get(VideoImport, item.id)
        assert row.status == "cancelled"
        assert row.parts == [] and not row.fingerprint and not row.result
    with pytest.raises(LookupError):
        imports.ready(item.owner, item.id)
    with pytest.raises(imports.Conflict):
        imports.receive(item.owner, item.id, 0, b"abcd")


@pytest.mark.parametrize("stage", ["uploading", "checking", "cancelled"])
def test_expiry_and_failed_cleanup_are_recoverable(
    session, objects, monkeypatch, stage
):
    if stage == "uploading":
        data = manifest()
        item = imports.start(
            secrets.token_bytes(32), uuid4(), 8, data["parts"], 8
        )
        imports.receive(item.owner, item.id, 0, b"abcd")
    else:
        item = claimed(b"abcd")
        if stage == "cancelled":
            imports.cancel(item.owner, item.id)
    with session.begin() as db:
        db.get(VideoImport, item.id).deadline = datetime.now(UTC) - timedelta(
            days=1
        )
    if stage == "uploading":
        with pytest.raises(imports.Conflict):
            imports.receive(item.owner, item.id, 1, b"efgh")
    with monkeypatch.context() as patch:

        def failed(_):
            raise storage.StorageError

        patch.setattr(storage, "discard", failed)
        with pytest.raises(storage.StorageError):
            imports.maintain()
    assert objects
    # A storage error shouldn't block cleanup of unrelated files.
    with session() as db:
        deferred = db.get(VideoImport, item.id)
        assert deferred.cleanup and deferred.deadline > datetime.now(UTC)
    other = claimed(b"efgh")
    imports.finish(other.id, other.event_id, error="invalid_media")
    imports.maintain()
    assert list(objects) == [imports.chunk_key(item.id, 0)]
    with session.begin() as db:
        db.get(VideoImport, item.id).deadline = datetime.now(UTC) - timedelta(
            days=1
        )
    imports.maintain()
    assert not objects
    with session() as db:
        state = db.get(VideoImport, item.id)
        assert not state.cleanup and state.deadline is None
        if stage == "cancelled":
            assert state.status == "cancelled"
        else:
            assert state.status == "failed" and state.error == "expired"


def test_mismatched_chunk_or_result_never_becomes_ready(objects):
    item = claimed(b"abcd")
    objects[imports.chunk_key(item.id, 0)] = b"efgh"
    worker.execute(item)
    assert imports.inventory(item.owner)[1][0].error == "object_mismatch"
    imports.maintain()
    assert not objects
    item = claimed(b"abcd")
    imports.finish(item.id, uuid4(), error="storage_failed")
    assert imports.inventory(item.owner)[1][0].status == "checking"
    imports.finish(
        item.id,
        item.event_id,
        result={
            "key": imports.file_key(item.id, item.event_id),
            "size": 4,
            "stored_size": 4,
            "sha256": digest(b"abcd"),
            "stored_sha256": digest(b"efgh"),
        },
    )
    assert imports.inventory(item.owner)[1][0].error == "object_mismatch"


@pytest.fixture
def clip(tmp_path):
    """A freshly encoded silent file for the local-file-only branch."""
    path = tmp_path / "video.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-nostdin",
            "-f",
            "lavfi",
            "-i",
            "color=size=64x48:rate=10:duration=1",
            "-c:v",
            "mpeg4",
            str(path),
        ],
        check=True,
    )
    return path


def test_only_an_import_can_measure_a_silent_clip(clip):
    result = inspect_import(clip, time.monotonic() + 10)
    assert result["audio"] is False and result["duration"] == 1
    assert "source_duration" not in result
    with pytest.raises(Rejected, match="missing_track"):
        verify(clip, 1)
    with pytest.raises(Rejected, match="duration_unverified"):
        verify(clip, None)
    with pytest.raises(Rejected, match="expired"):
        inspect_import(clip, 0)
    original = clip.read_bytes()
    for invalid, reason in [
        (b"PK" + b"0" * 20, "invalid_media"),
        (original[:-7], "invalid_media"),
        (original + (8).to_bytes(4) + b"pssh", "content_protected"),
    ]:
        clip.write_bytes(invalid)
        with pytest.raises(Rejected, match=reason):
            inspect_import(clip, time.monotonic() + 10)


def test_private_delivery_never_converts_a_failed_download(
    clip, session, api, objects, monkeypatch
):
    job_id = tasks.submit("https://x.com/i/web/status/123")
    job = tasks.lookup(job_id)
    assert tasks.claim(job.id, job.event_id)
    tasks.finish(
        job.id, job.event_id, error="visibility_unverified", stage="resolve"
    )
    original = tasks.lookup(job_id)
    assert original.status == "failed"

    data = clip.read_bytes()
    monkeypatch.setattr(imports, "PART_BYTES", len(data))
    monkeypatch.setattr(router.settings(), "max_bytes", len(data))
    monkeypatch.setattr(router.settings(), "import_quota_bytes", len(data))

    def store(path, key):
        objects[key] = path.read_bytes()
        return {
            "key": key,
            "stored_sha256": digest(objects[key]),
            "stored_size": len(objects[key]),
        }

    monkeypatch.setattr(storage, "store", store)
    receipt = api("POST", json=manifest(data)).json()
    path = "/" + receipt["id"]
    item_id = UUID(receipt["id"])
    assert api("PUT", path + "/parts/0", content=data).status_code == 200
    with session() as db:
        event_id = db.get(VideoImport, item_id).event_id
    item = imports.claim(item_id, event_id, 30)
    worker.execute(item)
    imports.maintain()
    assert len(objects) == 1
    delivery = api(path=path + "/file")
    assert delivery.content == data
    assert "no-store" in delivery.headers["cache-control"]
    assert delivery.headers["content-type"] == "video/mp4"
    result = api("POST", json=manifest(data))
    assert (
        result.json()["status"] == "ready" and result.json()["audio"] is False
    )
    assert result.json()["fps"] == 10
    for field in (
        "owner",
        "imports/",
        "staging/",
        "fingerprint",
        "stored_sha256",
        "video.mp4",
    ):
        assert field not in result.text
    with pytest.raises(LookupError):
        imports.ready(secrets.token_bytes(32), item_id)
    assert api("DELETE", path).status_code == 409
    assert api("DELETE", path + "/file").status_code == 204
    assert api(path=path + "/file").status_code == 404
    assert api().json()["available_bytes"] == len(data)
    imports.maintain()
    assert not objects
    current = tasks.lookup(job_id)
    assert current.status == "failed" and current.failures == original.failures
    assert current.event_id == original.event_id and current.result is None
