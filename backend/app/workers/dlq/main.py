from __future__ import annotations

import argparse
import asyncio
from datetime import UTC, datetime

from app.core.config import Settings
from app.core.db import create_engine, create_session_factory
from app.integrations.messaging.kafka import (
    KafkaDelivery,
    KafkaPublisher,
    new_consumer,
    process_record,
)
from app.workers.dlq.repository import DlqReplayRepository
from app.workers.dlq.service import ALLOWED_EVENTS, DlqReplayService


async def run(queue_name: str, actor: str, reason: str) -> None:
    settings = Settings(service_role="worker")
    if queue_name not in ALLOWED_EVENTS:
        raise ValueError("unknown dead letter topic")
    engine = create_engine(settings.database_url)
    brokers = settings.kafka_bootstrap_servers
    publisher = KafkaPublisher(brokers)
    consumer = new_consumer(brokers, queue_name, queue_name + ".replay")
    try:
        async with asyncio.timeout(30):
            await consumer.start()
            record = await consumer.getone()
        await publisher.start()
        service = DlqReplayService(
            DlqReplayRepository(create_session_factory(engine)),
            publisher,
            lambda: datetime.now(UTC),
        )

        async def replay(message: KafkaDelivery) -> None:
            audit = await service.replay(
                message, source_queue=queue_name, actor=actor, reason=reason
            )
            print(f"replayed audit_id={audit.id} event_id={audit.replay_event_id}")

        await process_record(consumer, record, replay, publisher, replay=True)
    finally:
        await asyncio.gather(publisher.close(), consumer.stop(), engine.dispose())


def main() -> None:
    parser = argparse.ArgumentParser(description="Replay one audited Kafka DLQ event")
    parser.add_argument("--queue", required=True, choices=tuple(ALLOWED_EVENTS))
    parser.add_argument("--actor", required=True)
    parser.add_argument("--reason", required=True)
    args = parser.parse_args()
    if not 1 <= len(args.actor.strip()) <= 128:
        parser.error("actor must contain 1-128 characters")
    if not 1 <= len(args.reason.strip()) <= 256:
        parser.error("reason must contain 1-256 characters")
    asyncio.run(run(args.queue, args.actor.strip(), args.reason.strip()))


if __name__ == "__main__":
    main()
