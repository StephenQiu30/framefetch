"""Authorized bounded recovery reads for realtime task subscriptions."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import TaskEventRow


class TaskEventStore:
    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def replay(
        self,
        owner_hash: str,
        task_type: str,
        task_id: UUID,
        after_version: int,
        *,
        limit: int = 100,
    ) -> tuple[dict[str, object], ...] | None:
        if (
            task_type not in {"download", "analysis"}
            or not 0 <= after_version <= 2**31 - 1
        ):
            return None
        task = (TaskEventRow.task_type == task_type, TaskEventRow.task_id == task_id)
        latest = (
            select(TaskEventRow.owner_hash, TaskEventRow.version)
            .where(*task)
            .order_by(TaskEventRow.version.desc())
            .limit(1)
            .subquery()
        )
        # An outer join distinguishes an active subscription with no newer
        # events from a missing or foreign task, in the same database snapshot.
        statement = (
            select(latest.c.version, TaskEventRow)
            .select_from(latest)
            .outerjoin(
                TaskEventRow,
                and_(
                    *task,
                    TaskEventRow.owner_hash == latest.c.owner_hash,
                    TaskEventRow.version > after_version,
                ),
            )
            .where(latest.c.owner_hash == owner_hash)
            .order_by(TaskEventRow.version.desc())
            .limit(limit + 1)
        )
        async with self._sessions() as session:
            rows = (await session.execute(statement)).all()
        if not rows:
            return None
        version, newest = rows[0]
        if newest is None:
            return ()
        if len(rows) > limit or version - after_version != len(rows):
            return (
                {"type": "task.snapshot", "event_id": str(newest.id), **newest.payload},
            )
        return tuple(
            {"type": "task.updated", "event_id": str(event.id), **event.payload}
            for _, event in reversed(rows)
        )
