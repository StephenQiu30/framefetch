from __future__ import annotations

import logging
from datetime import UTC, datetime
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from app.integrations.messaging.envelope import EventEnvelope
from app.integrations.messaging.kafka import topic_for
from app.services.download_execution.models import ExecutionDisposition
from app.workers.download.consumer import process_delivery
from app.workers.download.message import parse_download_requested


class FakeDelivery:
    def __init__(self, body: bytes, *, redelivered: bool = False) -> None:
        self.body = body
        self.redelivered = redelivered
        self.headers: dict[str, object] = {}
        self.acked = 0
        self.nacked: list[bool] = []

    async def ack(self) -> None:
        self.acked += 1

    async def nack(self, *, requeue: bool) -> None:
        self.nacked.append(requeue)


class FakeHandler:
    def __init__(self, result=ExecutionDisposition.ACK) -> None:
        self.result = result
        self.error: Exception | None = None

    async def execute(self, request):
        if self.error is not None:
            raise self.error
        return self.result


def body() -> bytes:
    job_id = uuid4()
    return EventEnvelope(
        schema_version=1,
        event_id=uuid4(),
        aggregate_id=job_id,
        event_type="download.requested",
        occurred_at=datetime.now(UTC),
        payload={"job_id": str(job_id), "attempt": 1, "version": 3},
    ).to_bytes()


async def test_consumer_preserves_expected_attempt_and_version_for_atomic_claim():
    message = FakeDelivery(body())
    handler = AsyncMock()
    handler.execute.return_value = ExecutionDisposition.ACK
    await process_delivery(message, handler)
    handler.execute.assert_awaited_once_with(parse_download_requested(message.body))
    assert message.acked == 1


@pytest.mark.asyncio
async def test_consumer_acks_only_converged_execution() -> None:
    success = FakeDelivery(body())
    await process_delivery(success, FakeHandler())
    assert (success.acked, success.nacked) == (1, [])

    retry = FakeDelivery(body())
    await process_delivery(retry, FakeHandler(ExecutionDisposition.REQUEUE))
    assert (retry.acked, retry.nacked) == (0, [True])


@pytest.mark.asyncio
async def test_consumer_dead_letters_bad_contract_and_requeues_faults() -> None:
    invalid = FakeDelivery(b"not-json")
    await process_delivery(invalid, FakeHandler())
    assert invalid.nacked == [False]

    transient = FakeDelivery(body())
    handler = FakeHandler()
    handler.error = OSError("database unavailable")
    await process_delivery(transient, handler)
    assert transient.nacked == [True]

    poison = FakeDelivery(body(), redelivered=True)
    await process_delivery(poison, handler)
    assert poison.nacked == [False]


@pytest.mark.asyncio
async def test_consumer_logs_the_delivery_retry_budget(
    caplog: pytest.LogCaptureFixture,
) -> None:
    poison = FakeDelivery(body(), redelivered=True)
    handler = FakeHandler()
    handler.error = OSError("database unavailable")

    with caplog.at_level(logging.WARNING):
        await process_delivery(poison, handler)

    record = caplog.records[-1]
    assert record.message == "download delivery dead_lettered"
    assert record.delivery_attempt == 2
    assert record.delivery_attempt_budget == 2
    assert record.delivery_budget_remaining == 0
    assert record.dlq_replay_count == 0


@pytest.mark.parametrize(
    "kind",
    [
        "download.requested",
        "analysis.report.publish.requested",
        "content.import.verify.requested",
    ],
)
def test_dead_topic_has_audited_replay(kind):
    from app.workers.dlq.service import ALLOWED_EVENTS

    assert ALLOWED_EVENTS[topic_for(kind) + ".dead"] == kind
