"""Independent command and notification dispatch over one producer."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from functools import partial

from app.core.config import Settings
from app.core.db import create_session_factory
from app.core.supervision import run_resilient
from app.integrations.messaging.kafka import KafkaPublisher
from app.repositories.outbox_repository import SqlAlchemyOutboxRepository
from app.workers.outbox.loop import OutboxLoopSettings, OutboxPublisherLoop
from sqlalchemy.ext.asyncio import AsyncEngine


@dataclass(slots=True)
class OutboxRuntime:
    publisher: KafkaPublisher
    loop: OutboxPublisherLoop

    async def serve(self, stop: asyncio.Event) -> None:
        await self.publisher.start()
        async with asyncio.TaskGroup() as tasks:
            tasks.create_task(run_resilient("outbox-commands", self.loop.run, stop))
            tasks.create_task(
                run_resilient(
                    "outbox-notifications",
                    partial(self.loop.run, notifications=True),
                    stop,
                )
            )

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
    )
