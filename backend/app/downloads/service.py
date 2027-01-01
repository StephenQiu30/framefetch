"""Sole writer of download state and producer of transactional events."""

from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import urlsplit
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import limits
from app.downloads.models import Job
from app.pairing import service as pairing
from app.shared.db import sessions
from app.shared.outbox import Event

AuthDeadlineCheck = Callable[[Session, UUID, str], datetime | None]
ReviewCheck = Callable[[Session, UUID], bool]


def _now(db: Session) -> datetime:
    current = db.scalar(select(func.clock_timestamp()))
    assert current is not None
    return current


def _enqueue(db: Session, job: Job, wait: int = 0) -> None:
    job.status = "queued"
    job.event_id = uuid4()
    job.deadline = None
    db.flush()
    delay = 2**job.retries if job.retries else 0
    db.add(
        Event(
            id=job.event_id,
            job_id=job.id,
            available=func.now() + timedelta(seconds=max(wait, delay)),
        )
    )


def create(db: Session, url: str) -> UUID:
    """Create a job and its first event within the caller's transaction."""
    job = Job(id=uuid4(), url=url, retries=0)
    db.add(job)
    _enqueue(db, job)
    return job.id


def submit(url: str) -> UUID:
    """Persist the public job and its notification together."""
    with sessions().begin() as db:
        return create(db, url)


def lookup(job_id: UUID) -> Job | None:
    """Read a detached snapshot."""
    with sessions().begin() as db:
        return db.get(Job, job_id)


def _permitted(
    db: Session,
    job: Job,
    *,
    check_deadline: AuthDeadlineCheck = pairing.operation_deadline,
) -> tuple[bool, datetime | None]:
    try:
        expiry = check_deadline(db, job.id, job.url)
    except PermissionError:
        _fail(db, job, "identity_unavailable", False, "authorization")
        return False, None
    if expiry is not None and job.deadline is not None:
        job.deadline = min(job.deadline, expiry)
    return True, expiry


def claim(job_id: UUID, event_id: UUID) -> tuple[str, str | None] | None:
    """Claim once and pass the previously bound selection to this attempt."""
    with sessions().begin() as db:
        job = db.get(Job, job_id, with_for_update=True)
        if not job or job.status != "queued" or job.event_id != event_id:
            return None
        now = _now(db)
        job.status = "running"
        job.error = None
        job.deadline = now + timedelta(seconds=limits().timeout_seconds + 120)
        allowed, _ = _permitted(db, job)
        return (job.url, job.selection) if allowed else None


def _active(
    db: Session, job_id: UUID, event_id: UUID
) -> tuple[Job, datetime | None] | None:
    job = db.get(Job, job_id, with_for_update=True)
    if not job or job.status != "running" or job.event_id != event_id:
        return None
    allowed, auth_deadline = _permitted(db, job)
    if allowed and job.deadline is not None and job.deadline > _now(db):
        return job, auth_deadline
    return None


def review_required(
    job_id: UUID,
    event_id: UUID,
    *,
    check_review: ReviewCheck = pairing.needs_review,
) -> bool | None:
    """Return None when this attempt must stop before uploading."""
    with sessions().begin() as db:
        if not _active(db, job_id, event_id):
            return None
        return check_review(db, job_id)


def bind(job_id: UUID, event_id: UUID, selection: str) -> bool:
    """Pin a non-secret selection digest before any media transfer."""
    with sessions().begin() as db:
        active = _active(db, job_id, event_id)
        if not active:
            return False
        job, _ = active
        if job.selection and job.selection != selection:
            _fail(db, job, "context_changed", False, "select")
            return False
        job.selection = selection
        return True


def _fail(
    db: Session,
    job: Job,
    reason: str,
    retryable: bool,
    stage: str,
    delay: int = 0,
    auth_deadline: datetime | None = None,
) -> None:
    previous = job.failures or []
    if reason == "address_expired" and any(
        f["reason"] == reason for f in previous
    ):
        retryable = False
    wait = max(delay, 2 ** (job.retries + 1))
    if reason != "expired" and (
        wait >= limits().timeout_seconds
        or (
            auth_deadline is not None
            and _now(db) + timedelta(seconds=wait) >= auth_deadline
        )
    ):
        retryable = False
    job.failures = [*previous, {"stage": stage, "reason": reason}]
    job.error = reason
    job.deadline = None
    if retryable and job.retries < limits().max_retries:
        job.retries += 1
        _enqueue(db, job, wait)
    else:
        job.status = "failed"


def recover() -> None:
    """Expire abandoned attempts even when Kafka offsets have advanced."""
    with sessions().begin() as db:
        expired = (
            select(Job)
            .where(Job.status == "running", Job.deadline < func.now())
            .with_for_update(skip_locked=True)
        )
        for job in db.scalars(expired):
            allowed, auth_deadline = _permitted(db, job)
            if allowed:
                _fail(
                    db,
                    job,
                    "expired",
                    True,
                    "execution",
                    auth_deadline=auth_deadline,
                )


def finish(
    job_id: UUID,
    event_id: UUID,
    *,
    result: dict[str, Any] | None = None,
    error: str | None = None,
    retryable: bool = False,
    stage: str = "execution",
    delay: int = 0,
) -> None:
    """Reject stale results and authorize only verified object receipts."""
    with sessions().begin() as db:
        active = _active(db, job_id, event_id)
        if not active:
            return
        job, auth_deadline = active
        if error:
            _fail(
                db,
                job,
                error,
                retryable,
                stage,
                delay,
                auth_deadline=auth_deadline,
            )
        elif (
            not result
            or not result.get("key")
            or not result.get("sha256")
            or result["sha256"] != result.get("stored_sha256")
            or result["size"] != result.get("stored_size")
        ):
            _fail(db, job, "object_mismatch", False, "storage")
        else:
            job.result = result
            job.deadline = None
            job.status = "completed"


def _platform(url: str) -> str | None:
    """Expose only known names, never a submitted hostname or query."""
    try:
        host = (urlsplit(url).hostname or "").lower()
    except ValueError:
        return None
    for domain, name in (
        ("youtube.com", "YouTube"),
        ("youtu.be", "YouTube"),
        ("bilibili.com", "哔哩哔哩"),
        ("b23.tv", "哔哩哔哩"),
        ("douyin.com", "抖音"),
        ("x.com", "X"),
        ("twitter.com", "X"),
        ("framatube.org", "Framatube"),
        ("instagram.com", "Instagram"),
        ("tiktok.com", "TikTok"),
    ):
        if host == domain or host.endswith("." + domain):
            return name
    return None


def recent() -> list[dict[str, Any]]:
    """First enqueue is transactional. Retry events must not change rank."""
    first = func.min(Event.available)
    query = (
        select(Job.id, Job.result, Job.url, first)
        .where(Job.status == "completed")
        .join(Event, Event.job_id == Job.id)
        .group_by(Job.id)
        .order_by(first.desc(), Job.id.desc())
        .limit(4)
    )
    with sessions().begin() as db:
        return [
            {
                "id": job_id,
                "poster": result.get("poster"),
                "title": result.get("title"),
                "format": "MP4",
                "result": result,
                "accepted_at": at,
                "platform": _platform(url),
            }
            for job_id, result, url, at in db.execute(query)
            if result is not None
        ]
