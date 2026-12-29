from datetime import UTC, datetime, timedelta
from uuid import uuid4

from app.core.db import create_session_factory
from app.repositories.analysis.worker_registry import SqlAlchemyAnalysisWorkerRegistry
from sqlalchemy import event


async def test_heartbeat_single_statement_preserves_newer_membership(postgres_engine):
    registry = SqlAlchemyAnalysisWorkerRegistry(
        create_session_factory(postgres_engine),
        expected_app_version="app",
        expected_message_schema_version=1,
        stale_after=timedelta(seconds=30),
    )
    now = datetime.now(UTC)
    worker = uuid4().hex
    statements = []

    def observe(conn, cursor, statement, params, context, many):
        statements.append(statement.split()[0])

    event.listen(postgres_engine.sync_engine, "before_cursor_execute", observe)
    try:
        for app_version, when in (("app", now), ("older", now - timedelta(seconds=1))):
            await registry.heartbeat(
                worker, app_version=app_version, message_schema_version=1, now=when
            )
    finally:
        event.remove(postgres_engine.sync_engine, "before_cursor_execute", observe)
    assert await registry.is_available(now)
    assert statements == ["INSERT", "INSERT"]
    assert not await registry.is_available(now + timedelta(seconds=31))
    await registry.unregister(worker)
    assert not await registry.is_available(now)
