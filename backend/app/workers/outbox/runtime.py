"""Outbox dispatch and operation-log retention inside the worker process."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from app.core.config import Settings
from app.core.db import create_session_factory
from app.integrations.messaging.kafka import KafkaPublisher
from app.repositories.operation_logs import OperationLogStore
from app.repositories.outbox_repository import SqlAlchemyOutboxRepository
from app.workers.outbox.loop import OutboxLoopSettings, OutboxPublisherLoop
from app.workers.outbox.operation_log_retention import OperationLogRetention
from sqlalchemy.ext.asyncio import AsyncEngine


@dataclass(slots=True)
class OutboxRuntime:
    publisher: KafkaPublisher
    loop: OutboxPublisherLoop
    retention: OperationLogRetention

    async def serve(self, stop: asyncio.Event) -> None:
        await self.publisher.start()
        try:
            async with asyncio.TaskGroup() as tasks:
                tasks.create_task(self.loop.run(stop))
                tasks.create_task(self.retention.run(stop))
        finally:
            await self.publisher.close()

    async def close(self) -> None:
        await self.publisher.close()


def build_runtime(
    settings: Settings, engine: AsyncEngine, *, publisher_id: str
) -> OutboxRuntime:
    sessions = create_session_factory(engine)
    publisher = KafkaPublisher(settings.kafka_bootstrap_servers)
    return OutboxRuntime(
        publisher=publisher,
        loop=OutboxPublisherLoop(
            repository=SqlAlchemyOutboxRepository(sessions),
            publisher=publisher,
            publisher_id=publisher_id,
            clock=lambda: datetime.now(UTC),
            settings=OutboxLoopSettings(
                batch_size=settings.outbox_batch_size,
                claim_lease=timedelta(seconds=settings.job_lease_seconds),
                poll_interval=settings.outbox_poll_interval_seconds,
            ),
        ),
        retention=OperationLogRetention(
            OperationLogStore(sessions),
            clock=lambda: datetime.now(UTC),
            retention=timedelta(days=settings.operation_log_retention_days),
            interval=settings.operation_log_purge_interval_seconds,
            batch_size=settings.operation_log_purge_batch_size,
        ),
    )
