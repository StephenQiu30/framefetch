"""Publish committed outbox records without touching task state."""

import time

from confluent_kafka import Producer
from sqlalchemy import func, select

from app.config import TOPIC, settings
from app.db import Event, Session


def publish(producer: Producer) -> bool:
    """Republish after a missing acknowledgement, including a relay crash."""
    with Session.begin() as db:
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
            TOPIC,
            key=str(event.job_id),
            value=str(event.id),
            on_delivery=lambda error, _: receipts.append(error),
        )
        producer.flush(6)
        if receipts != [None]:
            return False
        event.published = func.now()
        return True


if __name__ == "__main__":
    producer = Producer(
        {
            "bootstrap.servers": settings.kafka,
            "acks": "all",
            "enable.idempotence": True,
            "message.timeout.ms": 5000,
        }
    )
    while True:
        if not publish(producer):
            time.sleep(0.5)
