"""Kafka consumer for isolated report publication work."""

from __future__ import annotations

import asyncio
from contextlib import suppress

from app.integrations.messaging.kafka import KafkaDelivery
from app.workers.report.message import ReportMessageError, parse_report_requested
from app.workers.report.publisher import ReportPublisher


async def process_delivery(message: KafkaDelivery, publisher: ReportPublisher) -> None:
    try:
        requested = parse_report_requested(message.body)
    except ReportMessageError:
        await message.nack(requeue=False)
        return
    try:
        complete = await publisher.execute(requested)
    except asyncio.CancelledError:
        with suppress(Exception):
            await asyncio.shield(message.nack(requeue=True))
        raise
    except Exception:
        complete = False
    if complete:
        await message.ack()
    else:
        await message.nack(requeue=not bool(message.redelivered))
