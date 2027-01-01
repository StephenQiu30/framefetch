"""Own local browser consent. No platform credentials or task state here."""

import hashlib
import hmac
import secrets
from collections.abc import Callable
from datetime import datetime, timedelta
from functools import cache
from uuid import UUID, uuid4

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.config import HostSettings
from app.media.social import framatube_url
from app.pairing.models import BrowserAction, BrowserPair

EXTENSION_ID = "dmedgnnffgkbljdjmhaiacdihglgcghb"
CODE_TTL = timedelta(minutes=2)
SESSION_TTL = timedelta(minutes=15)
CONFIRM_TTL = timedelta(minutes=1)
MAX_ATTEMPTS = 5


@cache
def settings() -> HostSettings:
    """Keep the designated local target constant for this process."""
    return HostSettings()  # pyright: ignore[reportCallIssue]


def _now(db: Session) -> datetime:
    # now() is the start of the transaction, possibly before a lock wait.
    current = db.scalar(select(func.clock_timestamp()))
    assert current is not None
    return current


def _digest(secret: str) -> bytes:
    return hashlib.sha256(secret.encode("ascii")).digest()


def issue(db: Session) -> str:
    """Create a single-use invitation from the local administration command."""
    if not settings().pairing_enabled:
        raise ValueError("pairing_disabled")
    code = secrets.token_urlsafe(32)
    pair = BrowserPair(
        id=uuid4(),
        port=settings().api_port,
        digest=_digest(code),
        attempts=0,
        expires_at=_now(db) + CODE_TTL,
    )
    db.add(pair)
    return f"{pair.port}.{pair.id}.{code}"


def revoke_all(db: Session) -> None:
    """Allow the owner to disconnect even when the browser lost its token."""
    db.execute(
        update(BrowserPair)
        .where(BrowserPair.revoked_at.is_(None))
        .values(revoked_at=func.clock_timestamp())
    )


def _live(pair: BrowserPair, now: datetime) -> bool:
    return (
        settings().pairing_enabled
        and pair.port == settings().api_port
        and pair.revoked_at is None
        and pair.expires_at > now
    )


def proof(db: Session, pair_id: UUID, nonce: str) -> str | None:
    """Prove the local endpoint knows this verifier before sending a secret."""
    pair = db.get(BrowserPair, pair_id)
    if not pair or not _live(pair, _now(db)):
        return None
    message = f"{pair.port}.{pair.id}.{nonce}".encode("ascii")
    return hmac.digest(pair.digest, message, "sha256").hex()


def exchange(
    db: Session, pair_id: UUID, code: str
) -> tuple[str, datetime] | None:
    """Replace the invitation, serializing both guesses and competing claims.

    Return a failed exchange normally so a bad attempt commits.
    """
    pair = db.get(BrowserPair, pair_id, with_for_update=True)
    now = _now(db)
    if not pair or pair.connected_at or not _live(pair, now):
        return None
    if not secrets.compare_digest(pair.digest, _digest(code)):
        pair.attempts += 1
        if pair.attempts >= MAX_ATTEMPTS:
            pair.revoked_at = now
        return None
    token = secrets.token_urlsafe(32)
    pair.digest = _digest(token)
    pair.connected_at = now
    pair.expires_at = now + SESSION_TTL
    return token, pair.expires_at


def authenticate(db: Session, pair_id: UUID, token: str) -> BrowserPair | None:
    """Lock before checking the clock or acting on a connection."""
    pair = db.get(BrowserPair, pair_id, with_for_update=True)
    if (
        pair
        and pair.connected_at
        and secrets.compare_digest(pair.digest, _digest(token))
        and _live(pair, _now(db))
    ):
        return pair
    return None


def discard(
    db: Session, pair: BrowserPair, request_id: UUID | None = None
) -> None:
    """Invalidate incomplete confirmations, never a committed receipt."""
    query = delete(BrowserAction).where(
        BrowserAction.pair_id == pair.id, BrowserAction.job_id.is_(None)
    )
    if request_id is not None:
        query = query.where(BrowserAction.id == request_id)
    db.execute(query)


def disconnect(db: Session, pair: BrowserPair) -> None:
    """Revoke the connection and all outstanding operations atomically."""
    pair.revoked_at = _now(db)
    discard(db, pair)


def latest(db: Session, pair: BrowserPair) -> BrowserAction | None:
    """Scope recovery to this connection's last committed receipt."""
    return db.scalar(
        select(BrowserAction)
        .where(
            BrowserAction.pair_id == pair.id, BrowserAction.job_id.is_not(None)
        )
        .order_by(BrowserAction.created_at.desc())
        .limit(1)
    )


def prepare(
    db: Session, pair: BrowserPair, work: str, boot_id: UUID
) -> BrowserAction:
    """Replace any unconsumed prompt. Do not reserve a worker or a job."""
    framatube_url(work)
    discard(db, pair)
    now = _now(db)
    if not _live(pair, now):
        raise ValueError("identity_unavailable")
    action = BrowserAction(
        id=uuid4(),
        pair_id=pair.id,
        work=work,
        boot_id=boot_id,
        created_at=now,
        expires_at=min(now + CONFIRM_TTL, pair.expires_at),
    )
    db.add(action)
    return action


def confirm(
    db: Session,
    pair: BrowserPair,
    request_id: UUID,
    work: str,
    boot_id: UUID,
    enqueue: Callable[[str], UUID],
) -> UUID | None:
    """Consume a matching request once while the caller holds the pair lock."""
    action = db.get(BrowserAction, request_id)
    if not action or action.pair_id != pair.id or action.work != work:
        return None
    if action.job_id is not None:
        return action.job_id
    now = _now(db)
    if (
        action.boot_id != boot_id
        or action.expires_at <= now
        or not _live(pair, now)
    ):
        return None
    action.job_id = enqueue(framatube_url(work))
    return action.job_id


def operation_deadline(db: Session, job_id: UUID, url: str) -> datetime | None:
    """Lock against revocation. Only an unpaired task has no consent deadline."""
    action = db.scalar(
        select(BrowserAction).where(BrowserAction.job_id == job_id)
    )
    if action is None:
        return None
    pair = db.get(BrowserPair, action.pair_id, with_for_update=True)
    if (
        not pair
        or not pair.connected_at
        or not _live(pair, _now(db))
        or framatube_url(action.work) != url
    ):
        raise PermissionError("identity_unavailable")
    return pair.expires_at


def needs_review(db: Session, job_id: UUID) -> bool:
    """A browser-initiated job must recheck public permission before storage."""
    return (
        db.scalar(
            select(BrowserAction.id).where(BrowserAction.job_id == job_id)
        )
        is not None
    )
