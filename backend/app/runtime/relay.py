"""Publish committed outbox records without touching task state."""

import signal
import threading
from typing import Any

from confluent_kafka import Producer
from sqlalchemy import func, select

from app.config import BrokerSettings
from app.shared.db import check_database, sessions
from app.shared.outbox import Event


def publish(producer: Any, topic: str) -> bool:
    """Republish after a missing acknowledgement, including a relay crash."""
    with sessions().begin() as db:
        event = db.scalar(
            select(Event)
            .where(Event.published.is_(None), Event.available <= func.now())
            .order_by(Event.available)
            .limit(1)
            .with_for_update(skip_locked=True)
        )
        if not event:
            return False
        receipts: list[Any] = []
        producer.produce(
            topic,
            key=str(event.resource_id),
            value=str(event.id),
            headers=[("target", event.target)],
            on_delivery=lambda error, _: receipts.append(error),
        )
        producer.flush(6)
        if receipts != [None]:
            return False
        event.published = func.now()
        return True


def run(stop: threading.Event | None = None) -> None:
    """Publish notifications only after checking the existing database."""
    settings = BrokerSettings()  # pyright: ignore[reportCallIssue]
    check_database()
    shutdown = stop or threading.Event()
    if threading.current_thread() is threading.main_thread():
        for sig in (signal.SIGTERM, signal.SIGINT):
            signal.signal(sig, lambda *_: shutdown.set())
    producer = Producer(
        {
            "bootstrap.servers": settings.kafka,
            "acks": "all",
            "enable.idempotence": True,
            "message.timeout.ms": 5000,
        }
    )
    try:
        while not shutdown.is_set():
            if not publish(producer, settings.kafka_topic):
                shutdown.wait(0.5)
    finally:
        producer.flush(6)


if __name__ == "__main__":
    run()
