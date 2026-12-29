"""Claim and acknowledge transactional outbox events."""

from __future__ import annotations

from datetime import datetime, timedelta
from uuid import UUID

from sqlalchemy import Select, or_, select, update

from app.core.db import as_utc
from app.models import OutboxEventRow
from app.repositories.contracts import OutboxSnapshot
from app.repositories.operational_counter import increment_counter
from app.repositories.repository_base import RepositoryBase


def _snapshot(row: OutboxEventRow) -> OutboxSnapshot:
    return OutboxSnapshot(
        id=row.id,
        aggregate_type=row.aggregate_type,
        aggregate_id=row.aggregate_id,
        event_type=row.event_type,
        payload=dict(row.payload),
        publish_attempts=row.publish_attempts,
        available_at=as_utc(row.available_at),
        created_at=as_utc(row.created_at),
    )


def outbox_claim_statement(
    now: datetime, limit: int, *, notifications: bool = False
) -> Select[tuple[UUID]]:
    notification = OutboxEventRow.event_type == "task.state.changed"
    return (
        select(OutboxEventRow.id)
        .where(
            notification if notifications else ~notification,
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
        notifications: bool = False,
    ) -> tuple[OutboxSnapshot, ...]:
        if not 1 <= limit <= 1000:
            raise ValueError("limit must be between 1 and 1000")
        pending = outbox_claim_statement(now, limit, notifications=notifications).cte(
            "pending"
        )
        statement = (
            update(OutboxEventRow)
            .where(OutboxEventRow.id == pending.c.id)
            .values(
                lock_owner=publisher_id,
                lock_expires_at=now + lease_for,
                last_attempt_at=now,
                publish_attempts=OutboxEventRow.publish_attempts + 1,
            )
            .returning(OutboxEventRow)
            .execution_options(synchronize_session=False)
        )
        async with self._sessions() as session, session.begin():
            rows = [_snapshot(row) for row in await session.scalars(statement)]
        # UPDATE RETURNING does not promise the order of the locked candidates.
        return tuple(sorted(rows, key=lambda row: (row.created_at, row.id)))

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
