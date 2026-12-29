from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

import pytest
from app.models import TaskEventRow
from app.repositories.task_event_store import TaskEventStore
from sqlalchemy import delete, event
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker


@pytest.mark.asyncio
async def test_replay_returns_latest_snapshot_when_gap_exceeds_limit(
    postgres_engine: AsyncEngine,
) -> None:
    sessions = async_sessionmaker(postgres_engine, expire_on_commit=False)
    owner_hash = "a" * 64
    task_id = uuid4()
    now = datetime(2026, 8, 11, tzinfo=UTC)
    async with sessions() as session, session.begin():
        session.add_all(
            TaskEventRow(
                id=uuid4(),
                owner_hash=owner_hash,
                task_type="analysis",
                task_id=task_id,
                version=version,
                event_type="task.updated",
                payload={
                    "task_type": "analysis",
                    "task_id": str(task_id),
                    "version": version,
                    "status": "running",
                },
                occurred_at=now,
            )
            for version in range(1, 131)
        )

    replay = await TaskEventStore(sessions).replay(
        owner_hash, "analysis", task_id, 0, limit=100
    )

    assert replay is not None
    assert len(replay) == 1
    assert replay[0]["type"] == "task.snapshot"
    assert replay[0]["version"] == 130

    async with sessions() as session, session.begin():
        await session.execute(delete(TaskEventRow).where(TaskEventRow.version == 128))
    store = TaskEventStore(sessions)
    statements = []

    def record(*args):
        statements.append(args[2])

    event.listen(postgres_engine.sync_engine, "before_cursor_execute", record)
    try:
        gap = await store.replay(owner_hash, "analysis", task_id, 126)
        assert gap == replay
        assert len(statements) == 1
        contiguous = await store.replay(owner_hash, "analysis", task_id, 128)
        assert [item["version"] for item in contiguous] == [129, 130]
        assert await store.replay(owner_hash, "analysis", task_id, 130) == ()
        assert await store.replay("b" * 64, "analysis", task_id, 127) is None
        assert await store.replay(owner_hash, "analysis", uuid4(), 127) is None
        assert len(statements) == 5
    finally:
        event.remove(postgres_engine.sync_engine, "before_cursor_execute", record)
