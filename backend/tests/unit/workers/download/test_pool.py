"""Kafka partition workers bound concurrency and drain on shutdown."""

import asyncio
from unittest.mock import AsyncMock

import pytest
from app.core.supervision import supervise_group
from app.integrations.messaging.kafka import KafkaConsumer


async def test_pool_runs_jobs_concurrently_with_fixed_worker_count(monkeypatch):
    started = asyncio.Event()
    stop = asyncio.Event()
    pool = KafkaConsumer("broker", "download.requested", AsyncMock(), workers=3)
    count = 0

    async def member(signal):
        nonlocal count
        count += 1
        if count == 3:
            started.set()
        await signal.wait()

    monkeypatch.setattr(pool, "_member", member)
    task = asyncio.create_task(pool.run(stop))
    await asyncio.wait_for(started.wait(), 2)
    stop.set()
    await task
    assert count == 3


async def test_stopped_group_accepts_no_new_work(monkeypatch):
    stop = asyncio.Event()
    stop.set()
    pool = KafkaConsumer("broker", "download.requested", AsyncMock())
    member = AsyncMock()
    monkeypatch.setattr(pool, "_member", member)
    await pool.run(stop)
    member.assert_not_awaited()


@pytest.mark.parametrize("hang", [True, False])
async def test_inflight_work_drains_or_is_cancelled_at_deadline(monkeypatch, hang):
    pool = KafkaConsumer("broker", "download.requested", AsyncMock(), drain_seconds=0.1)
    stop = asyncio.Event()
    done = []

    async def member(signal):
        signal.set()
        if hang:
            await asyncio.Event().wait()
        await asyncio.sleep(0.01)
        done.append(True)

    monkeypatch.setattr(pool, "_member", member)
    await asyncio.wait_for(pool.run(stop), 2)
    assert bool(done) is not hang


async def test_failed_component_does_not_stop_process():
    global_stop = asyncio.Event()

    async def crash(_):
        raise RuntimeError("consumer offline")

    with pytest.raises(ExceptionGroup):
        await supervise_group(global_stop, crash)
    assert not global_stop.is_set()


async def test_one_failed_partition_member_does_not_cancel_inflight_download(
    monkeypatch,
):
    stop, started = asyncio.Event(), asyncio.Event()
    pool = KafkaConsumer("broker", "download.requested", AsyncMock(), workers=2)
    attempts = 0
    completed = []

    async def member(signal):
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            started.set()
            await signal.wait()
            completed.append(True)
        elif attempts == 2:
            await started.wait()
            raise ConnectionError("partition unavailable")
        else:
            signal.set()

    monkeypatch.setattr(pool, "_member", member)
    await asyncio.wait_for(pool.run(stop), 3)
    assert completed == [True]
    assert attempts == 3
