"""Sole writer of download state and producer of transactional events."""

from datetime import timedelta
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import limits
from app.db.models import Event, Job
from app.db.session import sessions
from app.services import pairing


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


def claim(job_id: UUID, event_id: UUID) -> tuple[str, str | None] | None:
    """Claim once and pass the previously bound selection to this attempt."""
    with sessions().begin() as db:
        job = db.get(Job, job_id, with_for_update=True)
        if not job or job.status != "queued" or job.event_id != event_id:
            return None
        now = db.scalar(select(func.clock_timestamp()))
        job.status = "running"
        job.error = None
        job.deadline = now + timedelta(seconds=limits().timeout_seconds + 120)
        return (job.url, job.selection) if _permitted(db, job) else None


def _permitted(db: Session, job: Job) -> bool:
    try:
        expiry = pairing.operation_deadline(db, job.id, job.url)
    except PermissionError:
        _fail(db, job, "identity_unavailable", False, "authorization")
        return False
    if expiry:
        job.deadline = min(job.deadline, expiry)
    return True


def _active(db: Session, job_id: UUID, event_id: UUID) -> Job | None:
    job = db.get(Job, job_id, with_for_update=True)
    if (
        job
        and job.status == "running"
        and job.event_id == event_id
        and _permitted(db, job)
        and job.deadline > db.scalar(select(func.clock_timestamp()))
    ):
        return job
    return None


def review_required(job_id: UUID, event_id: UUID) -> bool | None:
    """Return None when this attempt must stop before uploading."""
    with sessions().begin() as db:
        if not _active(db, job_id, event_id):
            return None
        return pairing.needs_review(db, job_id)


def bind(job_id: UUID, event_id: UUID, selection: str) -> bool:
    """Pin a non-secret selection digest before any media transfer."""
    with sessions().begin() as db:
        job = _active(db, job_id, event_id)
        if not job:
            return False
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
) -> None:
    previous = job.failures or []
    if reason == "address_expired" and any(
        f["reason"] == reason for f in previous
    ):
        retryable = False
    wait = max(delay, 2 ** (job.retries + 1))
    if (
        job.deadline
        and reason != "expired"
        and (
            db.scalar(select(func.clock_timestamp())) + timedelta(seconds=wait)
            >= job.deadline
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
            .where(Job.deadline < func.now())
            .with_for_update(skip_locked=True)
        )
        for job in db.scalars(expired):
            if _permitted(db, job):
                _fail(db, job, "expired", True, "execution")


def finish(
    job_id: UUID,
    event_id: UUID,
    *,
    result: dict | None = None,
    error: str | None = None,
    retryable: bool = False,
    stage: str = "execution",
    delay: int = 0,
) -> None:
    """Reject stale results and authorize only verified object receipts."""
    with sessions().begin() as db:
        job = _active(db, job_id, event_id)
        if not job:
            return
        if error:
            _fail(db, job, error, retryable, stage, delay)
        elif (
            not result
            or not result.get("key")
            or not result.get("sha256")
            or result["sha256"] != result.get("stored_sha256")
            or result["size"] != result["stored_size"]
        ):
            _fail(db, job, "object_mismatch", False, "storage")
        else:
            job.result = result
            job.deadline = None
            job.status = "completed"
