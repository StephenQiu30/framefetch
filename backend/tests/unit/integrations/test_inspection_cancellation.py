"""Cancel Outbox delivery requires both scheduling and Runner confirmations."""

import asyncio
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from app.integrations.messaging.envelope import EventEnvelope
from app.integrations.messaging.kafka import KafkaDelivery
from app.services.downloads.errors import PersistenceNotFound
from app.services.downloads.intent_models import IntentSnapshot, IntentStatus
from app.workers.download.activities import InspectionActivities
from app.workers.download.command import InspectionCommand

NOW = datetime(2026, 10, 1, tzinfo=UTC)


def setup():
    state = IntentSnapshot(
        uuid4(),
        "a" * 64,
        IntentStatus.CANCELLING,
        2,
        NOW + timedelta(seconds=120),
        0,
        None,
        None,
        "cancelled",
        NOW,
        NOW,
    )
    repo = AsyncMock()
    repo.execution_state.return_value = state
    inspector = AsyncMock()
    handler = InspectionActivities(repo, inspector, AsyncMock(), clock=lambda: NOW)
    event = EventEnvelope(
        schema_version=1,
        event_id=uuid4(),
        aggregate_id=state.id,
        event_type="download.intent.cancelled",
        occurred_at=NOW,
        payload={"intent_id": str(state.id), "generation": 0},
    )
    return handler, repo, inspector.cancel, KafkaDelivery(event.to_bytes())


async def test_cancel_waits_for_runner_cleanup():
    handler, repo, stopped, message = setup()
    started, done = asyncio.Event(), asyncio.Event()

    async def cleanup(*args):
        started.set()
        await done.wait()

    stopped.side_effect = cleanup
    task = asyncio.create_task(handler.consume(message))
    await asyncio.wait_for(started.wait(), 2)
    repo.confirm_cancel.assert_not_awaited()
    assert message.result is None
    done.set()
    await task
    assert message.result == "done"
    repo.confirm_cancel.assert_awaited_once()


async def test_lost_runner_cancel_ack_is_retried_before_terminal_commit():
    handler, repo, stopped, message = setup()
    stopped.side_effect = [RuntimeError("response lost"), None]
    with pytest.raises(RuntimeError):
        await handler.consume(message)
    repo.confirm_cancel.assert_not_awaited()
    assert message.result is None
    await handler.consume(message)
    assert stopped.await_count == 2
    repo.confirm_cancel.assert_awaited_once()


async def test_missing_local_task_still_requires_runner_cleanup():
    handler, repo, stopped, message = setup()
    await handler.consume(message)
    stopped.assert_awaited_once_with(
        InspectionCommand(str(repo.execution_state.return_value.id), 0).task_id
    )
    repo.confirm_cancel.assert_awaited_once()


async def test_unavailable_state_cannot_confirm():
    handler, repo, stopped, message = setup()
    repo.execution_state.side_effect = RuntimeError()
    with pytest.raises(RuntimeError):
        await handler.consume(message)
    stopped.assert_not_awaited()
    repo.confirm_cancel.assert_not_awaited()


@pytest.mark.parametrize(
    "kind", ["download.intent.requested", "download.intent.cancelled"]
)
async def test_missing_intent_does_not_poison_its_partition(kind):
    handler, repo, stopped, message = setup()
    message.body = replace(
        EventEnvelope.from_bytes(message.body), event_type=kind
    ).to_bytes()
    repo.claim.return_value = None
    repo.execution_state.side_effect = PersistenceNotFound()
    await handler.consume(message)
    assert message.result == "done"
    stopped.assert_not_awaited()
    repo.confirm_cancel.assert_not_awaited()


@pytest.mark.parametrize(
    "updates", [{"status": IntentStatus.CANCELLED}, {"generation": 1}]
)
async def test_terminal_and_stale_cancellations_are_noops(updates):
    handler, repo, stopped, message = setup()
    repo.execution_state.return_value = replace(
        repo.execution_state.return_value, **updates
    )
    await handler.consume(message)
    stopped.assert_not_awaited()
    repo.confirm_cancel.assert_not_awaited()
    assert message.result == "done"
