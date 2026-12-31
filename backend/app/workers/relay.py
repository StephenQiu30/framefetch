"""Publish committed outbox records without touching task state."""

import time

from confluent_kafka import Producer
from sqlalchemy import func, select

from app.config import BrokerSettings
from app.db.models import Event
from app.db.session import check_database, sessions


def publish(producer: Producer, topic: str) -> bool:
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
        receipts = []
        producer.produce(
            topic,
            key=str(event.job_id or event.import_id),
            value=str(event.id),
            on_delivery=lambda error, _: receipts.append(error),
        )
        producer.flush(6)
        if receipts != [None]:
            return False
        event.published = func.now()
        return True


def run() -> None:
    """Publish notifications only after checking the existing database."""
    settings = BrokerSettings()
    check_database()
    producer = Producer(
        {
            "bootstrap.servers": settings.kafka,
            "acks": "all",
            "enable.idempotence": True,
            "message.timeout.ms": 5000,
        }
    )
    while True:
        if not publish(producer, settings.kafka_topic):
            time.sleep(0.5)


if __name__ == "__main__":
    run()
