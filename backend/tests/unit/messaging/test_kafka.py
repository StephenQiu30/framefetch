import asyncio
import re
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from aiokafka import TopicPartition
from aiokafka.errors import UnknownTopicOrPartitionError
from app.integrations.messaging.envelope import EventEnvelope, EventEnvelopeError
from app.integrations.messaging.kafka import (
    KafkaPublisher,
    new_consumer,
    process_record,
    topic_for,
)


def event() -> EventEnvelope:
    return EventEnvelope(
        schema_version=1,
        event_id=uuid4(),
        aggregate_id=uuid4(),
        event_type="download.requested",
        occurred_at=datetime(2026, 8, 6, tzinfo=UTC),
        payload={"job_id": str(uuid4()), "attempt": 0, "version": 0},
    )


def record():
    return SimpleNamespace(
        topic="video.download",
        value=event().to_bytes(),
        key=b"id",
        headers=[],
        partition=1,
        offset=21,
    )


def test_no_implicit_route():
    with pytest.raises(EventEnvelopeError):
        topic_for("unknown")
    assert topic_for("download.intent.requested") != topic_for(
        "download.intent.cancelled"
    )


async def test_confirmed_publish_and_key():
    producer = AsyncMock()
    producer.client.cluster.partitions_for_topic = Mock(return_value={0})
    publisher = KafkaPublisher("localhost:9092")
    publisher.producer = producer
    request = event()
    await publisher.publish(request)
    producer.send_and_wait.assert_awaited_once_with(
        "video.download",
        request.to_bytes(),
        key=str(request.aggregate_id).encode(),
        headers=[],
    )
    producer.send_and_wait.side_effect = TimeoutError()
    with pytest.raises(TimeoutError):
        await publisher.publish(request)


@pytest.mark.parametrize(
    "topic", ["video.download", "video.download.dead", "framefetch.events"]
)
def test_consumer_discovers_only_exact_existing_topic(monkeypatch, topic):
    factory = Mock()
    monkeypatch.setattr("app.integrations.messaging.kafka.AIOKafkaConsumer", factory)
    consumer = new_consumer("localhost:9092", topic, "test", latest=True)
    # Explicit topic metadata requests may create a topic on a shared broker.
    assert not factory.call_args.args
    assert factory.call_args.kwargs["auto_offset_reset"] == "latest"
    assert not factory.call_args.kwargs["enable_auto_commit"]
    pattern = re.compile(consumer.subscribe.call_args.kwargs["pattern"])
    assert pattern.match(topic)
    for other in (topic.replace(".", "_"), topic + ".dead", "extra." + topic):
        assert not pattern.match(other)


@pytest.mark.parametrize(
    "topic", ["video.download", "video.download.dead", "framefetch.events"]
)
async def test_missing_destination_never_reaches_named_metadata_lookup(
    monkeypatch, topic
):
    producer = AsyncMock()
    partitions = Mock(return_value=None)
    producer.client.cluster.partitions_for_topic = partitions
    monkeypatch.setattr(
        "app.integrations.messaging.kafka.AIOKafkaProducer", lambda **kwargs: producer
    )
    publisher = KafkaPublisher("localhost:9092")
    await publisher.start()
    producer.client.force_metadata_update.assert_awaited_once_with()
    with pytest.raises(UnknownTopicOrPartitionError):
        await publisher.send(topic, b"event", None, {})
    producer.send_and_wait.assert_not_awaited()
    # Metadata refresh after provisioning makes the same publisher usable.
    partitions.return_value = {0}
    await publisher.send(topic, b"event", None, {})
    partitions.assert_called_with(topic)
    producer.send_and_wait.assert_awaited_once()
    producer.client.force_metadata_update.assert_awaited_once()
    await publisher.close()


async def test_failed_start_closes_partial_producer(monkeypatch):
    producer = AsyncMock()
    producer.start.side_effect = RuntimeError()
    monkeypatch.setattr(
        "app.integrations.messaging.kafka.AIOKafkaProducer", lambda **kwargs: producer
    )
    with pytest.raises(RuntimeError):
        await KafkaPublisher("localhost:9092").start()
    producer.stop.assert_awaited_once()


async def test_waiting_for_producer_id_is_bounded_and_cleans_up(monkeypatch):
    producer = AsyncMock()
    producer.start.side_effect = asyncio.Event().wait
    monkeypatch.setattr(
        "app.integrations.messaging.kafka.AIOKafkaProducer", lambda **kwargs: producer
    )
    monkeypatch.setattr("app.integrations.messaging.kafka._START_TIMEOUT", 0.02)
    publisher = KafkaPublisher("localhost:9092")
    async with asyncio.timeout(1):
        with pytest.raises(TimeoutError):
            await publisher.start()
    producer.stop.assert_awaited_once()
    assert publisher.producer is None


async def test_commit_only_after_ack():
    client = AsyncMock()

    async def handle(message):
        client.commit.assert_not_awaited()
        await message.ack()

    await process_record(client, record(), handle, AsyncMock())
    client.commit.assert_awaited_once_with({TopicPartition("video.download", 1): 22})


async def test_dead_publication_failure_keeps_offset():
    client, publisher = AsyncMock(), AsyncMock()
    publisher.send.side_effect = TimeoutError()

    async def handle(message):
        await message.nack(requeue=False)

    with pytest.raises(TimeoutError):
        await process_record(client, record(), handle, publisher)
    client.commit.assert_not_awaited()


async def test_retry_then_dead_before_commit():
    client, publisher = AsyncMock(), AsyncMock()
    seen = []

    async def handle(message):
        seen.append(message.redelivered)
        await message.nack(requeue=not message.redelivered)

    await process_record(client, record(), handle, publisher)
    assert seen == [False, True]
    assert publisher.send.await_args.args[0] == "video.download.dead"
    client.commit.assert_awaited_once()


@pytest.mark.parametrize("values", [[b"4"], [b"invalid"], [None], [b"3", b"0"]])
async def test_invalid_replay_budget_never_resets_to_zero(values):
    client, handler = AsyncMock(), AsyncMock()
    item = record()
    item.topic += ".dead"
    item.headers = [("x-replay-count", value) for value in values]
    with pytest.raises(EventEnvelopeError):
        await process_record(client, item, handler, AsyncMock(), replay=True)
    client.commit.assert_not_awaited()
    handler.assert_not_awaited()


async def test_rejected_command_keeps_replay_budget_and_audit_id():
    client, publisher = AsyncMock(), AsyncMock()
    item = record()
    original_id = str(uuid4())
    item.headers = [
        ("x-replay-count", b"2"),
        ("x-original-event-id", original_id.encode()),
        ("unrelated", b"not forwarded"),
    ]

    async def reject(message):
        await message.nack(requeue=False)

    await process_record(client, item, reject, publisher)
    assert publisher.send.await_args.args[3] == {
        "x-replay-count": 2,
        "x-original-event-id": original_id,
    }
    client.commit.assert_awaited_once()
