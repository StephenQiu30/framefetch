"""Browser authorization, task isolation and recovery on PostgreSQL."""

import asyncio
import hashlib
import hmac
import json
import secrets
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import func, select

from app.config import HostSettings
from app.downloads import executor as worker
from app.downloads import service as tasks
from app.downloads.models import Job
from app.main import app
from app.pairing import router
from app.pairing import service as pairing
from app.pairing.models import BrowserAction, BrowserPair
from app.shared import storage
from app.shared.outbox import Event

HOST = "127.0.0.1:18111"
ORIGIN = "chrome-extension://" + pairing.EXTENSION_ID
WORK = "kkGMgK9ZtnKfYAgnEtQxbv"
OTHER = "9dRFC6Ya11NCVeYKn8ZhiD"
SCOPE = {"platform": "framatube", "action": "save_public", "work": WORK}
RESULT = {
    "key": "private",
    "sha256": "a",
    "stored_sha256": "a",
    "size": 1,
    "stored_size": 1,
}


def post(path, auth, fields=None, *, headers=None, raw=None):
    pair_id, secret = auth

    async def send():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://" + HOST
        ) as api:
            request_headers = {
                "Origin": ORIGIN,
                "Content-Type": "application/json",
                **({"Authorization": "Bearer " + secret} if secret else {}),
                **(headers or {}),
            }
            body = raw or json.dumps({"pair_id": pair_id, **(fields or {})})
            return await api.post(
                "/api/pairing/" + path, headers=request_headers, content=body
            )

    return asyncio.run(send())


@pytest.fixture
def invitation(session, monkeypatch):
    settings = HostSettings(api_port=18111, pairing_enabled=True)
    monkeypatch.setattr(pairing, "settings", lambda: settings)
    with session.begin() as db:
        _, ref, code = pairing.issue(db).split(".")
    return ref, code


@pytest.fixture
def connection(invitation):
    result = post("exchange", invitation)
    assert result.status_code == 200
    return invitation[0], result.json()["token"]


def prompt(connection):
    response = post("prepare", connection, SCOPE)
    assert response.status_code == 200
    return {**SCOPE, "request_id": response.json()["request_id"]}


def submit(connection):
    action = prompt(connection)
    result = post("confirm", connection, action)
    assert result.status_code == 200
    return tasks.lookup(UUID(result.json()["id"]))


@pytest.mark.parametrize(
    "headers",
    [
        {"Origin": ""},
        {"Origin": "https://example.org"},
        {"Origin": ORIGIN + ".invalid"},
        {"Host": "localhost:18111"},
        {"Host": "127.0.0.1:18112"},
        {"Host": "example.org:18111", "X-Forwarded-Host": HOST},
        {"Content-Type": "text/plain"},
        {"Cookie": "sentinel"},
        {"Content-Encoding": "gzip"},
    ],
)
def test_reject_foreign_requests(invitation, headers):
    response = post("exchange", invitation, headers=headers)
    assert response.status_code == 403
    assert "sentinel" not in response.text
    assert post("exchange", invitation).status_code == 200


def test_message_boundaries(invitation):
    assert post("issue", invitation).status_code == 404
    assert post("exchange?token=sentinel", invitation).status_code == 403
    assert post("exchange", invitation, raw="x" * 1025).status_code == 413
    duplicate = '{"pair_id":"sentinel","pair_id":"' + invitation[0] + '"}'
    assert post("exchange", invitation, raw=duplicate).status_code == 422
    assert post("exchange", (invitation[0], None)).status_code == 401
    pairing.settings().pairing_enabled = False
    assert post("exchange", invitation).status_code == 404


def test_proof_rotation_and_nonrenewal(session, invitation, caplog):
    ref, code = invitation
    nonce = secrets.token_hex(32)
    expected = hmac.digest(
        hashlib.sha256(code.encode()).digest(),
        f"18111.{ref}.{nonce}".encode(),
        "sha256",
    )
    resp = post("proof", (ref, None), {"nonce": nonce})
    assert resp.json() == {"proof": expected.hex()}
    assert post("resume", invitation).status_code == 401
    result = post("exchange", invitation)
    assert result.headers["cache-control"] == "no-store"
    token = result.json()["token"]
    assert code != token and code not in result.text
    assert post("exchange", invitation).status_code == 401
    assert post("resume", invitation).status_code == 401
    assert post("proof", (ref, None), {"nonce": nonce}).json() != resp.json()
    resumed = post("resume", (ref, token))
    assert resumed.json() == {
        "expires_at": result.json()["expires_at"],
        "latest": None,
    }
    with session() as db:
        row = db.get(BrowserPair, UUID(ref))
        assert row.digest == hashlib.sha256(token.encode()).digest()
        assert row.expires_at - row.connected_at == timedelta(minutes=15)
        for marker in (token, code):
            assert marker not in str(vars(row)) + caplog.text + resumed.text


def test_bad_codes_exhaust_only_their_invitation(invitation, session):
    ref, _ = invitation
    for _ in range(5):
        assert post("exchange", (ref, "a" * 43)).status_code == 401
    assert post("exchange", invitation).status_code == 401
    with session() as db:
        assert db.get(BrowserPair, UUID(ref)).revoked_at


def test_expired_code(invitation, session):
    with session.begin() as db:
        db.get(BrowserPair, UUID(invitation[0])).expires_at = datetime.now(
            UTC
        ) - timedelta(seconds=1)
    assert post("exchange", invitation).status_code == 401


@pytest.mark.parametrize(
    "bad",
    [
        {"platform": "x"},
        {"action": "read"},
        {"position": 2},
        {"url": "http://localhost/sentinel"},
        {"work": "https://framatube.org/w/" + WORK},
        {"work": WORK + "?token=sentinel"},
        {"work": "../" + WORK},
        {"headers": {"Cookie": "sentinel"}},
        {"file": "/sentinel"},
        {"work": "0" * 22},
        {"work": "a" * 22 + "\n"},
    ],
)
def test_closed_scope(connection, bad):
    response = post("prepare", connection, {**SCOPE, **bad})
    assert response.status_code == 422 and "sentinel" not in response.text


def test_stale_prompt_or_wrong_scope_creates_nothing(
    connection, session, monkeypatch
):
    first = prompt(connection)
    second = prompt(connection)
    assert post("confirm", connection, first).status_code == 409
    assert (
        post("confirm", connection, {**second, "work": OTHER}).status_code
        == 409
    )
    assert (
        post(
            "cancel", connection, {"request_id": second["request_id"]}
        ).status_code
        == 204
    )
    assert post("confirm", connection, second).status_code == 409
    third = prompt(connection)
    assert post("resume", connection).json()["latest"] is None
    assert post("confirm", connection, third).status_code == 409
    fourth = prompt(connection)
    monkeypatch.setattr(router, "_BOOT", uuid4())
    assert post("confirm", connection, fourth).status_code == 409
    with session.begin() as db:
        _, other, code = pairing.issue(db).split(".")
    token = post("exchange", (other, code)).json()["token"]
    fifth = prompt(connection)
    assert post("confirm", (other, token), fifth).status_code == 409
    with session.begin() as db:
        row = db.get(BrowserAction, UUID(fifth["request_id"]))
        assert row.expires_at - row.created_at == timedelta(minutes=1)
        row.created_at -= timedelta(minutes=2)
        row.expires_at -= timedelta(minutes=2)
    assert post("confirm", connection, fifth).status_code == 409
    assert post("resume", connection).json()["latest"] is None


def test_receipt_is_atomic_idempotent_and_redacted(
    connection, session, monkeypatch
):
    action = prompt(connection)
    created = []
    original = tasks.create

    def interrupt(db, url):
        created.append(original(db, url))
        db.flush()
        raise RuntimeError("rollback")

    with monkeypatch.context() as patch:
        patch.setattr(tasks, "create", interrupt)
        with pytest.raises(RuntimeError, match="rollback"):
            post("confirm", connection, action)
    assert tasks.lookup(created[0]) is None
    with session() as db:
        assert not db.get(BrowserAction, UUID(action["request_id"])).job_id
        assert (
            db.scalar(select(Event).where(Event.job_id == created[0])) is None
        )
    receipt = post("confirm", connection, action).json()
    assert receipt == post("confirm", connection, action).json()
    assert post("resume", connection).json()["latest"] == receipt
    with session() as db:
        job = db.get(Job, UUID(receipt["id"]))
        events = db.scalars(select(Event).where(Event.job_id == job.id)).all()
        assert len(events) == 1 and events[0].id == job.event_id
        assert job.url == "https://framatube.org/w/" + WORK
        for marker in (*connection, action["request_id"]):
            assert marker not in str(vars(job)) + str(vars(events[0]))
    assert post("disconnect", connection).status_code == 204
    assert post("confirm", connection, action).status_code == 401


@pytest.mark.parametrize(
    "phase",
    [
        "queued",
        "running",
        "bound",
        "expired",
        "disabled",
        "recovery",
        "mismatch",
        "complete",
    ],
)
def test_revocation_order(connection, session, phase):
    job = submit(connection)
    ids = (job.id, job.event_id)
    if phase != "queued":
        assert tasks.claim(*ids) == (job.url, None)
        assert tasks.claim(*ids) is None
    if phase in ("bound", "complete", "mismatch"):
        assert tasks.bind(*ids, "selection")
    if phase == "complete":
        tasks.finish(*ids, result=RESULT)
    if phase == "expired":
        with session.begin() as db:
            db.get(BrowserPair, UUID(connection[0])).expires_at = datetime.now(
                UTC
            ) - timedelta(seconds=1)
    elif phase == "disabled":
        pairing.settings().pairing_enabled = False
    elif phase == "mismatch":
        with session.begin() as db:
            db.get(Job, job.id).url = "https://framatube.org/w/" + OTHER
    else:
        assert post("disconnect", connection).status_code == 204
    if phase == "queued":
        assert tasks.claim(*ids) is None
    elif phase == "running":
        assert tasks.bind(*ids, "selection") is False
    elif phase == "recovery":
        with session.begin() as db:
            db.get(Job, job.id).deadline = datetime.now(UTC) - timedelta(
                seconds=1
            )
        tasks.recover()
    tasks.finish(*ids, result=RESULT)
    final = tasks.lookup(job.id)
    if phase == "complete":
        assert final.status == "completed" and final.result == RESULT
    else:
        assert (
            final.status == "failed" and final.error == "identity_unavailable"
        )
        assert final.result is None and final.retries == 0
    with session() as db:
        assert (
            db.scalar(
                select(func.count())
                .select_from(Event)
                .where(Event.job_id == job.id)
            )
            == 1
        )


def test_revoke_all_does_not_affect_anonymous_jobs(connection, session):
    job = submit(connection)
    with session.begin() as db:
        pairing.revoke_all(db)
    assert post("resume", connection).status_code == 401
    assert tasks.claim(job.id, job.event_id) is None
    public = tasks.lookup(tasks.submit(job.url))
    assert tasks.claim(public.id, public.event_id) == (job.url, None)
    assert tasks.review_required(public.id, public.event_id) is False


@pytest.mark.parametrize(
    "withdrawn",
    ["visibility_unverified", "content_protected", "context_changed"],
)
def test_worker_rechecks_permission_before_storage(
    connection, monkeypatch, withdrawn
):
    job = submit(connection)
    ids = (job.id, job.event_id)
    assert tasks.claim(*ids) == (job.url, None)
    review = (
        {"fingerprint": "changed"}
        if withdrawn == "context_changed"
        else {"error": withdrawn, "stage": "resolve"}
    )
    outputs = iter([{"fingerprint": "bound"}, RESULT, review])

    def run(*args, **kwargs):
        return SimpleNamespace(stdout=json.dumps(next(outputs)))

    monkeypatch.setattr(worker.subprocess, "run", run)
    monkeypatch.setattr(
        storage, "store", lambda *_: pytest.fail("unexpected upload")
    )
    worker.execute(*ids, job.url)
    final = tasks.lookup(job.id)
    assert final.error == withdrawn and final.result is None


def test_retry_cannot_outlive_consent(connection, session):
    job = submit(connection)
    with session.begin() as db:
        pair = db.get(BrowserPair, UUID(connection[0]))
        pair.expires_at = datetime.now(UTC) + timedelta(seconds=30)
        expiry = pair.expires_at
    assert tasks.claim(job.id, job.event_id) == (job.url, None)
    assert tasks.lookup(job.id).deadline == expiry
    tasks.finish(
        job.id, job.event_id, error="rate_limited", retryable=True, delay=60
    )
    final = tasks.lookup(job.id)
    assert final.status == "failed" and final.retries == 0


def test_revoked_while_storing_never_publishes_file(connection, monkeypatch):
    """A valid storage receipt must still lose to a committed revocation."""
    job = submit(connection)
    ids = job.id, job.event_id
    assert tasks.claim(*ids) == (job.url, None)
    outputs = iter([{"fingerprint": "bound"}, RESULT, {"fingerprint": "bound"}])

    def run(*args, **kwargs):
        return SimpleNamespace(stdout=json.dumps(next(outputs)))

    def store(*args):
        assert post("disconnect", connection).status_code == 204
        return RESULT

    monkeypatch.setattr(worker.subprocess, "run", run)
    monkeypatch.setattr(storage, "store", store)
    worker.execute(*ids, job.url)
    final = tasks.lookup(job.id)
    assert final.error == "identity_unavailable" and final.result is None
    assert final.retries == 0


def test_confirmation_window_does_not_expire_a_bound_job(connection, session):
    job = submit(connection)
    with session.begin() as db:
        action = db.scalar(
            select(BrowserAction).where(BrowserAction.job_id == job.id)
        )
        action.created_at -= timedelta(minutes=2)
        action.expires_at -= timedelta(minutes=2)
    assert tasks.claim(job.id, job.event_id) == (job.url, None)
    assert tasks.bind(job.id, job.event_id, "bound")
    tasks.finish(job.id, job.event_id, result=RESULT)
    assert tasks.lookup(job.id).status == "completed"
