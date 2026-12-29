import asyncio
from unittest.mock import AsyncMock

from app.integrations.messaging.kafka import KafkaDelivery
from app.models import MediaInspectionRow, OutboxEventRow
from app.repositories.outbox_repository import SqlAlchemyOutboxRepository
from app.workers.outbox.loop import OutboxPublisherLoop
from sqlalchemy import func, select
from tests.integration.api.test_download_intent_routes import (
    URL,
    WaitingRunner,
    components,
)
from tests.integration.api.test_download_routes import TEST_USER


def dispatch(sessions, clock, publisher):
    return OutboxPublisherLoop(
        repository=SqlAlchemyOutboxRepository(sessions),
        publisher=publisher,
        publisher_id="test-publisher",
        clock=lambda: clock[0],
    )


async def lose_publish_ack(sessions):
    async with sessions() as session, session.begin():
        event = await session.scalar(select(OutboxEventRow).with_for_update())
        assert event.published_at is not None
        event.published_at = None


async def test_start_ack_loss_and_redelivery_keep_one_resolve(postgres_engine):
    service, repo, activities, clock, sessions = components(postgres_engine)
    await service.create(URL, TEST_USER.owner_hash, "outbox")
    publisher = AsyncMock()
    loop = dispatch(sessions, clock, publisher)
    assert await loop.run_once() == 1
    await lose_publish_ack(sessions)
    assert await loop.run_once() == 1
    for call in publisher.publish.await_args_list:
        body = call.args[0].to_bytes()
        assert URL.encode() not in body and b"url_ciphertext" not in body
        message = KafkaDelivery(body)
        await activities.consume(message)
        assert message.result == "done"
    assert await runner_result_count(sessions) == 1


async def test_cancel_outbox_interrupts_running_command(postgres_engine):
    runner = WaitingRunner()
    service, repo, activities, clock, sessions = components(postgres_engine, runner)
    intent = await service.create(URL, TEST_USER.owner_hash, "cancel")
    publisher = AsyncMock()
    loop = dispatch(sessions, clock, publisher)
    assert await loop.run_once() == 1
    work = asyncio.create_task(
        activities.consume(
            KafkaDelivery(publisher.publish.await_args.args[0].to_bytes())
        )
    )
    await asyncio.wait_for(runner.entered.wait(), 10)
    await service.cancel(intent.id, TEST_USER.owner_hash)
    assert await loop.run_once() == 1
    await activities.consume(
        KafkaDelivery(publisher.publish.await_args.args[0].to_bytes())
    )
    await asyncio.wait_for(work, 10)
    assert runner.stopped.is_set()
    assert (await repo.get(intent.id, TEST_USER.owner_hash)).status == "cancelled"
    assert await runner_result_count(sessions) == 0


async def runner_result_count(sessions):
    async with sessions() as session:
        return await session.scalar(
            select(func.count()).select_from(MediaInspectionRow)
        )
