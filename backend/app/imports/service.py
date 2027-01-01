"""Own video import state. Only digests and durable receipts leave this module."""

import hashlib
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.imports.models import VideoImport
from app.shared import storage
from app.shared.db import sessions
from app.shared.outbox import Event

PART_BYTES = 4 * 1024 * 1024
MAX_PARTS = 2048
_ACTIVE = VideoImport.status.not_in(("failed", "cancelled"))


class Conflict(Exception):
    """The operation does not match the current import or its manifest."""


class QuotaExceeded(Exception):
    """The owner's remaining storage cannot accommodate this file."""


def _now(db: Session) -> datetime:
    current = db.scalar(select(func.clock_timestamp()))
    assert current is not None
    return current


def _used(db: Session, owner: bytes) -> int:
    query = select(func.sum(VideoImport.size)).where(
        VideoImport.owner == owner, _ACTIVE
    )
    return int(db.scalar(query) or 0)


def part_count(size: int) -> int:
    return 1 + (size - 1) // PART_BYTES


def inventory(owner: bytes) -> tuple[int, list[VideoImport]]:
    """Report in-flight reservations and checked files to one owner only."""
    with sessions()() as db:
        items = db.scalars(
            select(VideoImport)
            .where(
                VideoImport.owner == owner, VideoImport.status != "cancelled"
            )
            .order_by(VideoImport.confirmed_at.desc())
        )
        return _used(db, owner), list(items)


def start(
    owner: bytes, request_id: UUID, size: int, parts: list[str], quota: int
) -> VideoImport:
    """Reserve once, even across tabs or after a lost completion response."""
    fingerprint = hashlib.sha256("".join(parts).encode("ascii")).digest()
    with sessions().begin() as db:
        # Serialize just the owner's quota check and reservation, never uploads.
        db.execute(
            select(
                func.pg_advisory_xact_lock(
                    int.from_bytes(owner[:8], signed=True)
                )
            )
        )
        now = _now(db)
        existing = db.get(VideoImport, request_id, with_for_update=True)
        if existing:
            if (
                existing.owner != owner
                or existing.fingerprint != fingerprint
                or existing.size != size
                or existing.status == "cancelled"
                or (
                    existing.status == "uploading"
                    and existing.deadline is not None
                    and existing.deadline <= now
                )
            ):
                raise Conflict
            return existing
        match = db.scalar(
            select(VideoImport)
            .where(
                VideoImport.owner == owner,
                VideoImport.fingerprint == fingerprint,
                _ACTIVE,
            )
            .with_for_update()
        )
        if match:
            if match.size != size:
                raise Conflict
            if match.status != "uploading" or (
                match.deadline is not None and match.deadline > now
            ):
                return match
            _fail(match, "expired")
            db.flush()
        if _used(db, owner) + size > quota:
            raise QuotaExceeded
        item = VideoImport(
            id=request_id,
            owner=owner,
            fingerprint=fingerprint,
            size=size,
            parts=parts,
            received=0,
            confirmed_at=now,
            status="uploading",
            deadline=now + timedelta(hours=24),
            cleanup=False,
        )
        db.add(item)
        return item


def _owned(
    db: Session, owner: bytes, item_id: UUID, *, lock: bool = False
) -> VideoImport:
    query = select(VideoImport).where(
        VideoImport.id == item_id, VideoImport.owner == owner
    )
    item = db.scalar(query.with_for_update() if lock else query)
    if item is None:
        raise LookupError
    return item


def chunk_key(item_id: UUID, part: int) -> str:
    return f"staging/{item_id}/{part}"


def file_key(item_id: UUID, event_id: UUID) -> str:
    return f"imports/{item_id}/{event_id}.mp4"


def _validate_part(
    item: VideoImport,
    part: int,
    data: bytes,
    digest: str,
    now: datetime,
) -> None:
    if (
        item.status in ("cancelled", "failed")
        or not 0 <= part < len(item.parts)
        or part > item.received
        or len(data) != min(PART_BYTES, item.size - part * PART_BYTES)
        or digest != item.parts[part]
    ):
        raise Conflict
    if (
        item.status == "uploading"
        and item.deadline is not None
        and item.deadline <= now
    ):
        raise Conflict


def receive(owner: bytes, item_id: UUID, part: int, data: bytes) -> VideoImport:
    """Accept the next exact chunk without holding a DB row lock during S3 I/O."""
    digest = hashlib.sha256(data).hexdigest()
    with sessions().begin() as db:
        item = _owned(db, owner, item_id, lock=False)
        _validate_part(item, part, data, digest, _now(db))
        if part < item.received:
            return item
    storage.put_chunk(chunk_key(item_id, part), data)
    with sessions().begin() as db:
        item = _owned(db, owner, item_id, lock=True)
        _validate_part(item, part, data, digest, _now(db))
        if part < item.received:
            return item
        item.received += 1
        if item.received == len(item.parts):
            item.status = "queued"
            item.deadline = None
            item.event_id = uuid4()
            db.add(Event(id=item.event_id, import_id=item.id))
        return item


def cancel(owner: bytes, item_id: UUID, *, delete_file: bool = False) -> None:
    """Revoke access immediately. The worker removes private objects."""
    with sessions().begin() as db:
        item = _owned(db, owner, item_id, lock=True)
        if item.status != "cancelled":
            if (item.status == "ready") != delete_file:
                raise Conflict
            # Let an in-flight writer finish or lose its lease before cleanup.
            # Otherwise a late upload could recreate an already deleted object.
            if item.status != "checking":
                item.deadline = None
            item.status = "cancelled"
            item.result = item.error = item.fingerprint = None
            item.parts = []
            item.received = 0
            item.cleanup = True


def ready(owner: bytes, item_id: UUID) -> dict[str, Any]:
    with sessions()() as db:
        item = _owned(db, owner, item_id)
        if item.status == "cancelled":
            raise LookupError
        if item.status != "ready" or item.result is None:
            raise Conflict
        return item.result


def claim(item_id: UUID, event_id: UUID, timeout: int) -> VideoImport | None:
    with sessions().begin() as db:
        item = db.get(VideoImport, item_id, with_for_update=True)
        if not item or item.status != "queued" or item.event_id != event_id:
            return None
        now = _now(db)
        item.status = "checking"
        item.deadline = now + timedelta(seconds=timeout + 120)
        return item


def _fail(item: VideoImport, reason: str) -> None:
    item.status = "failed"
    item.error = reason
    item.deadline = None
    item.cleanup = True


def finish(
    item_id: UUID,
    event_id: UUID,
    *,
    result: dict[str, Any] | None = None,
    error: str = "invalid_media",
) -> None:
    """Only the active attempt may register its measured private object."""
    with sessions().begin() as db:
        item = db.get(VideoImport, item_id, with_for_update=True)
        if not item or item.event_id != event_id:
            return
        if item.status in ("cancelled", "failed"):
            # Cancellation may have raced the object write.
            item.cleanup = True
            item.deadline = None
            return
        if item.status != "checking":
            return
        if item.deadline is not None and item.deadline <= _now(db):
            _fail(item, "expired")
        elif not result:
            _fail(item, error)
        elif (
            result.get("key") != file_key(item_id, event_id)
            or result.get("size") != item.size
            or result.get("stored_size") != item.size
            or not result.get("sha256")
            or result.get("stored_sha256") != result["sha256"]
        ):
            _fail(item, "object_mismatch")
        else:
            item.status = "ready"
            item.deadline = None
            item.result = result
            item.cleanup = True


def maintain() -> None:
    """Bound each pass. Defer failed deletes so other files can be cleaned."""
    with sessions().begin() as db:
        expired = db.scalars(
            select(VideoImport)
            .where(
                VideoImport.status.in_(("uploading", "checking")),
                VideoImport.deadline <= func.now(),
            )
            .limit(20)
            .with_for_update(skip_locked=True)
        )
        for item in expired:
            _fail(item, "expired")
    with sessions().begin() as db:
        item = db.scalar(
            select(VideoImport)
            .where(
                VideoImport.cleanup,
                VideoImport.deadline.is_(None)
                | (VideoImport.deadline <= func.now()),
            )
            .order_by(
                VideoImport.deadline.nulls_first(), VideoImport.confirmed_at
            )
            .limit(1)
            .with_for_update(skip_locked=True)
        )
        if not item:
            return
        keys = [chunk_key(item.id, i) for i in range(part_count(item.size))]
        if item.event_id and item.status != "ready":
            keys.append(file_key(item.id, item.event_id))
        try:
            storage.discard(keys)
        except storage.StorageError:
            item.deadline = _now(db) + timedelta(seconds=30)
        else:
            item.cleanup = False
            item.deadline = None
            return
    # Commit the next allowed attempt before reporting the failure.
    raise storage.StorageError
