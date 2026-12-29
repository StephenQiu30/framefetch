from datetime import UTC, datetime, timedelta
from uuid import uuid4

from app.models import OutboxEventRow
from app.repositories.outbox_repository import SqlAlchemyOutboxRepository
from sqlalchemy import event, insert, select
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker


async def test_claim_skips_locked_and_other_class_in_one_statement(
    postgres_engine: AsyncEngine,
) -> None:
    now = datetime.now(UTC)
    lease = timedelta(seconds=30)
    repository = SqlAlchemyOutboxRepository(async_sessionmaker(postgres_engine))
    notification, locked, earlier, later = [uuid4() for _ in range(4)]
    rows = [
        {
            "id": key,
            "aggregate_type": "task" if key == notification else "download_job",
            "aggregate_id": uuid4(),
            "event_type": "task.state.changed"
            if key == notification
            else "download.requested",
            "payload": {},
            "available_at": now,
            "created_at": now + timedelta(seconds=index),
        }
        for index, key in enumerate((notification, locked, earlier, later))
    ]
    async with postgres_engine.begin() as connection:
        await connection.execute(insert(OutboxEventRow), list(reversed(rows)))

    statements = []

    def observe(_conn, _cursor, statement, *_args):
        statements.append(statement)

    async with postgres_engine.begin() as connection:
        await connection.execute(
            select(OutboxEventRow.id)
            .where(OutboxEventRow.id == locked)
            .with_for_update()
        )
        event.listen(postgres_engine.sync_engine, "before_cursor_execute", observe)
        try:
            batch = await repository.claim_outbox("publisher", now, lease, limit=2)
        finally:
            event.remove(postgres_engine.sync_engine, "before_cursor_execute", observe)
        assert [row.id for row in batch] == [earlier, later]
        assert len(statements) == 1
        assert "SKIP LOCKED" in statements[0] and "RETURNING" in statements[0]
        assert not await repository.claim_outbox("other", now, lease)
        (notice,) = await repository.claim_outbox(
            "updates", now, lease, notifications=True
        )
        assert notice.id == notification
        assert not await repository.claim_outbox(
            "other", now, lease, notifications=True
        )
    (released,) = await repository.claim_outbox("other", now, lease)
    assert released.id == locked
    assert released.publish_attempts == 1
