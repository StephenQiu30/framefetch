"""Claim and acknowledge transactional outbox events."""

from __future__ import annotations

from datetime import datetime, timedelta
from uuid import UUID

from sqlalchemy import Select, or_, select, update

from app.models import OutboxEventRow
from app.repositories.contracts import OutboxSnapshot
from app.repositories.downloads.mapping import outbox_snapshot
from app.repositories.operational_counter import increment_counter
from app.repositories.repository_base import RepositoryBase


def outbox_claim_statement(now: datetime, limit: int) -> Select[tuple[OutboxEventRow]]:
    return (
        select(OutboxEventRow)
        .where(
            OutboxEventRow.published_at.is_(None),
            OutboxEventRow.available_at <= now,
            or_(
                OutboxEventRow.next_attempt_at.is_(None),
                OutboxEventRow.next_attempt_at <= now,
            ),
            or_(
                OutboxEventRow.lock_expires_at.is_(None),
                OutboxEventRow.lock_expires_at <= now,
            ),
        )
        .order_by(OutboxEventRow.created_at, OutboxEventRow.id)
        .limit(limit)
        .with_for_update(skip_locked=True)
    )


class SqlAlchemyOutboxRepository(RepositoryBase):
    async def claim_outbox(
        self,
        publisher_id: str,
        now: datetime,
        lease_for: timedelta,
        *,
        limit: int = 100,
    ) -> tuple[OutboxSnapshot, ...]:
        if not 1 <= limit <= 1000:
            raise ValueError("limit must be between 1 and 1000")
        statement = outbox_claim_statement(now, limit)
        async with self._sessions() as session, session.begin():
            rows = tuple((await session.scalars(statement)).all())
            for row in rows:
                row.lock_owner = publisher_id
                row.lock_expires_at = now + lease_for
                row.last_attempt_at = now
                row.publish_attempts += 1
            await session.flush()
            return tuple(outbox_snapshot(row) for row in rows)

    async def mark_outbox_published(
        self, event_id: UUID, publisher_id: str, now: datetime
    ) -> bool:
        return await self._settle(
            event_id, publisher_id, now, error=None, retry_at=None
        )

    async def mark_outbox_failed(
        self,
        event_id: UUID,
        publisher_id: str,
        now: datetime,
        error: str,
        retry_at: datetime,
    ) -> bool:
        return await self._settle(
            event_id, publisher_id, now, error=error, retry_at=retry_at
        )

    async def _settle(
        self,
        event_id: UUID,
        publisher_id: str,
        now: datetime,
        *,
        error: str | None,
        retry_at: datetime | None,
    ) -> bool:
        statement = (
            update(OutboxEventRow)
            .where(
                OutboxEventRow.id == event_id,
                OutboxEventRow.published_at.is_(None),
                OutboxEventRow.lock_owner == publisher_id,
                OutboxEventRow.lock_expires_at > now,
            )
            .values(
                published_at=now if error is None else None,
                lock_owner=None,
                lock_expires_at=None,
                last_attempt_at=now,
                last_error=None if error is None else error[:512],
                next_attempt_at=retry_at,
            )
            .returning(OutboxEventRow.id)
        )
        async with self._sessions() as session, session.begin():
            if await session.scalar(statement) is None:
                return False
            await increment_counter(
                session, "outbox_confirm", "ack" if error is None else "failed"
            )
            return True
