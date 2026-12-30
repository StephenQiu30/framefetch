"""Kafka transports. A group member processes one partition record at a time."""

from __future__ import annotations

import asyncio
import re
from collections.abc import Awaitable, Callable, Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any
from uuid import UUID, uuid4

from aiokafka import (  # type: ignore[import-untyped]
    AIOKafkaConsumer,
    AIOKafkaProducer,
    TopicPartition,
)
from aiokafka.errors import UnknownTopicOrPartitionError  # type: ignore[import-untyped]

from app.core.config import KafkaSettings
from app.core.supervision import run_resilient
from app.integrations.messaging.envelope import EventEnvelope, EventEnvelopeError

_START_TIMEOUT = 30.0
_METADATA_REFRESH_MS = 30_000

TOPICS = {
    "download.intent.requested": "framefetch.inspect",
    "download.intent.cancelled": "framefetch.cancel",
    "download.requested": "video.download",
    "analysis.requested": "framefetch.analysis",
    "analysis.report.publish.requested": "video.analysis-report",
    "content.import.verify.requested": "video.import",
    "watermark.requested": "video.watermark",
    "task.state.changed": "framefetch.events",
}


def topic_for(event: str) -> str:
    try:
        return TOPICS[event]
    except KeyError:
        raise EventEnvelopeError("unsupported Kafka event") from None


def consumer_members(settings: KafkaSettings, event: str) -> int:
    match event:
        case "download.intent.requested":
            return 2
        case "download.requested":
            return settings.download_worker_threads
        case "content.import.verify.requested" | "analysis.report.publish.requested":
            return settings.import_report_workers
        case _:
            return 1


class KafkaPublisher:
    def __init__(self, brokers: str) -> None:
        self.brokers = brokers
        self.producer: AIOKafkaProducer | None = None

    async def start(self) -> None:
        producer = AIOKafkaProducer(
            bootstrap_servers=self.brokers,
            acks="all",
            enable_idempotence=True,
            request_timeout_ms=10000,
            metadata_max_age_ms=_METADATA_REFRESH_MS,
        )
        try:
            # Negotiating an idempotent producer ID may retry indefinitely.
            async with asyncio.timeout(_START_TIMEOUT):
                await producer.start()
                # Bootstrap only discovers brokers. No topic names means the
                # client refreshes existing partitions without provisioning.
                await producer.client.force_metadata_update()
        except BaseException:
            await producer.stop()
            raise
        self.producer = producer

    async def publish(
        self, envelope: EventEnvelope, *, headers: Mapping[str, str | int] | None = None
    ) -> None:
        await self.send(
            topic_for(envelope.event_type),
            envelope.to_bytes(),
            str(envelope.aggregate_id).encode(),
            headers or {},
        )

    async def send(
        self, topic: str, body: bytes, key: bytes | None, headers: Mapping[str, object]
    ) -> None:
        if self.producer is None:
            raise RuntimeError("producer not started")
        async with asyncio.timeout(10):
            # aiokafka asks for named metadata on a cache miss, which can
            # auto-create even a missing DLQ. Let the Outbox retry instead.
            if not self.producer.client.cluster.partitions_for_topic(topic):
                raise UnknownTopicOrPartitionError(topic)
            await self.producer.send_and_wait(
                topic,
                body,
                key=key,
                headers=[
                    (k, str(v).encode())
                    for k, v in headers.items()
                    if k in {"x-replay-count", "x-original-event-id"}
                ],
            )

    async def close(self) -> None:
        producer, self.producer = self.producer, None
        if producer:
            await producer.stop()


@dataclass
class KafkaDelivery:
    body: bytes
    redelivered: bool = False
    headers: dict[str, object] = field(default_factory=dict)
    result: str | None = None

    async def ack(self) -> None:
        self.result = "done"

    async def nack(self, *, requeue: bool) -> None:
        self.result = "retry" if requeue else "dead"


Handler = Callable[[KafkaDelivery], Awaitable[None]]


def _replay_headers(headers: Iterable[tuple[str, bytes | None]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in headers:
        if key not in {"x-replay-count", "x-original-event-id"}:
            continue
        if key in result or value is None:
            raise EventEnvelopeError("invalid replay headers")
        if key == "x-replay-count":
            if value not in {b"0", b"1", b"2", b"3"}:
                raise EventEnvelopeError("invalid replay count")
            result[key] = int(value)
        else:
            try:
                identifier = str(UUID(value.decode("ascii")))
            except ValueError:
                raise EventEnvelopeError("invalid original event id") from None
            if identifier.encode() != value:
                raise EventEnvelopeError("invalid original event id")
            result[key] = identifier
    if "x-original-event-id" in result and not result.get("x-replay-count"):
        raise EventEnvelopeError("missing replay count")
    return result


async def process_record(
    consumer: AIOKafkaConsumer,
    record: Any,
    handler: Handler,
    publisher: KafkaPublisher,
    *,
    replay: bool = False,
) -> None:
    try:
        headers = _replay_headers(record.headers)
    except EventEnvelopeError:
        if replay:
            raise
        # Quarantine an invalid command without resetting its replay budget.
        message = KafkaDelivery(record.value or b"", headers={"x-replay-count": 3})
        await message.nack(requeue=False)
    else:
        message = KafkaDelivery(record.value or b"", headers=headers)
        await handler(message)
    if message.result == "retry" and not replay:
        await asyncio.sleep(1)
        message.redelivered = True
        message.result = None
        await handler(message)
    if message.result == "dead" and not replay:
        if publisher.producer is None:
            await publisher.start()
        await publisher.send(
            record.topic + ".dead", message.body, record.key, message.headers
        )
    elif message.result != "done":
        raise RuntimeError("Kafka record unresolved")
    await consumer.commit(
        {TopicPartition(record.topic, record.partition): record.offset + 1}
    )


class KafkaConsumer:
    @classmethod
    def for_worker(
        cls, settings: KafkaSettings, event: str, handler: Handler
    ) -> KafkaConsumer:
        return cls(
            settings.kafka_bootstrap_servers,
            event,
            handler,
            workers=consumer_members(settings, event),
        )

    def __init__(
        self,
        brokers: str,
        event: str,
        handler: Handler,
        *,
        workers: int = 1,
        broadcast: bool = False,
        drain_seconds: float = 30,
    ) -> None:
        self.brokers, self.topic, self.handler = brokers, topic_for(event), handler
        if workers < 1 or drain_seconds <= 0:
            raise ValueError("invalid consumer bounds")
        self.drain_seconds = drain_seconds
        self.workers, self.broadcast = workers, broadcast
        self.group = self.topic + (".live-" + uuid4().hex if broadcast else ".workers")
        self._members: set[AIOKafkaConsumer] = set()

    @property
    def assigned(self) -> bool:
        """Read local assignments only, including changes during a rebalance."""
        return any(member.assignment() for member in self._members)

    async def run(self, stop: asyncio.Event) -> None:
        if stop.is_set():
            return
        async with asyncio.TaskGroup() as group:
            members = [
                group.create_task(
                    run_resilient(f"{self.topic}-{index}", self._member, stop)
                )
                for index in range(self.workers)
            ]
            await stop.wait()
            _, pending = await asyncio.wait(members, timeout=self.drain_seconds)
            for member in pending:
                member.cancel()

    async def _member(self, stop: asyncio.Event) -> None:
        consumer = new_consumer(self.brokers, self.topic, self.group, self.broadcast)
        publisher = KafkaPublisher(self.brokers)
        try:
            await consumer.start()
            self._members.add(consumer)
            while not stop.is_set():
                batch = await consumer.getmany(timeout_ms=500, max_records=1)
                for records in batch.values():
                    for record in records:
                        if stop.is_set():
                            return
                        await process_record(consumer, record, self.handler, publisher)
        finally:
            self._members.discard(consumer)
            try:
                await consumer.stop()
            finally:
                await publisher.close()


def new_consumer(
    brokers: str, topic: str, group: str, latest: bool = False
) -> AIOKafkaConsumer:
    consumer = AIOKafkaConsumer(
        bootstrap_servers=brokers,
        group_id=group,
        metadata_max_age_ms=_METADATA_REFRESH_MS,
        enable_auto_commit=False,
        auto_offset_reset="latest" if latest else "earliest",
        max_poll_interval_ms=10_800_000,
        max_poll_records=1,
    )
    # Pattern subscriptions discover existing topics from all-topic metadata.
    # A literal subscription would request a missing topic by name.
    consumer.subscribe(pattern=rf"^{re.escape(topic)}$")
    return consumer
