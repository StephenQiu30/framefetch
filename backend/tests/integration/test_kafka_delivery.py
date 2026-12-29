"""Verify redelivery and offset commits in an isolated Kafka test group."""

import asyncio
from datetime import UTC, datetime
from uuid import uuid4

from aiokafka import TopicPartition
from app.integrations.messaging.envelope import EventEnvelope
from app.integrations.messaging.kafka import (
    TOPICS,
    KafkaConsumer,
    KafkaPublisher,
    new_consumer,
    process_record,
)
from tests.integration.api.test_download_intent_routes import URL, components
from tests.integration.api.test_download_routes import TEST_USER
from tests.integration.test_intent_messaging import (
    dispatch,
    lose_publish_ack,
    runner_result_count,
)
from tests.unit.services.fakes import FakeRunner
from tests.unit.services.test_inspect_media import runner_result

TOPIC = "framefetch.test.delivery"


async def test_offset_survives_restart_only_after_ack(kafka_brokers, monkeypatch):
    monkeypatch.setitem(TOPICS, "download.requested", TOPIC)
    group = "framefetch-test-" + uuid4().hex
    publisher = KafkaPublisher(kafka_brokers)
    job_id = uuid4()
    event = EventEnvelope(
        1,
        uuid4(),
        job_id,
        "download.requested",
        datetime.now(UTC),
        {"job_id": str(job_id), "attempt": 0, "version": 0},
    )

    async def deliver(ack):
        consumer = new_consumer(kafka_brokers, TOPIC, group)
        try:
            await consumer.start()
            while True:
                record = await consumer.getone()
                if record.value == event.to_bytes():
                    break
            assert record.key == str(event.aggregate_id).encode()
            partition = TopicPartition(TOPIC, record.partition)
            assert await consumer.committed(partition) is None
            if ack:

                async def accept(message):
                    await message.ack()

                await process_record(consumer, record, accept, publisher)
                assert await consumer.committed(partition) == record.offset + 1
            return record.partition, record.offset
        finally:
            await consumer.stop()

    async with asyncio.timeout(120):
        await publisher.start()
        try:
            await publisher.publish(event)
            first = await deliver(False)
            assert await deliver(True) == first
        finally:
            await publisher.close()


async def test_outbox_duplicate_delivery_creates_one_inspection(
    kafka_brokers, postgres_engine, monkeypatch
):
    monkeypatch.setitem(TOPICS, "download.intent.requested", TOPIC)
    runner = FakeRunner(runner_result())
    service, repo, activities, clock, sessions = components(postgres_engine, runner)
    intent = await service.create(URL, TEST_USER.owner_hash, str(uuid4()))
    stop = asyncio.Event()
    received = []

    async def inspect(message):
        event = EventEnvelope.from_bytes(message.body)
        if event.aggregate_id != intent.id:
            await message.ack()
            return
        assert URL.encode() not in message.body
        await activities.consume(message)
        received.append(event)
        if len(received) == 2:
            stop.set()

    consumer = KafkaConsumer(kafka_brokers, "download.intent.requested", inspect)
    consumer.group = "framefetch-test-" + uuid4().hex
    publisher = KafkaPublisher(kafka_brokers)
    async with asyncio.timeout(120):
        await publisher.start()
        try:
            loop = dispatch(sessions, clock, publisher)
            assert await loop.run_once() == 1
            await lose_publish_ack(sessions)
            assert await loop.run_once() == 1
            await consumer.run(stop)
        finally:
            await publisher.close()
    assert received[0] == received[1]
    assert runner.seen == [URL]
    assert await runner_result_count(sessions) == 1
    assert (await repo.execution_state(intent.id)).status == "ready"
