from __future__ import annotations

import asyncio

import pytest
from app.core.supervision import run_resilient


@pytest.mark.asyncio
async def test_failing_component_restarts_without_stopping_siblings() -> None:
    stop = asyncio.Event()
    attempts = 0
    healthy_running = asyncio.Event()
    recovered = asyncio.Event()

    async def flaky(event: asyncio.Event) -> None:
        nonlocal attempts
        attempts += 1
        if attempts < 3:
            raise RuntimeError("broker unavailable")
        recovered.set()
        await event.wait()

    async def healthy(event: asyncio.Event) -> None:
        healthy_running.set()
        await event.wait()

    tasks = [
        asyncio.create_task(run_resilient("flaky", flaky, stop, initial_delay=0.01)),
        asyncio.create_task(run_resilient("healthy", healthy, stop)),
    ]
    await asyncio.wait_for(recovered.wait(), 2)
    assert healthy_running.is_set() and not tasks[1].done()
    assert attempts == 3
    stop.set()
    await asyncio.wait_for(asyncio.gather(*tasks), 2)


async def test_lease_monitor_cancels_one_execution_without_losing_consumer():
    stop = asyncio.Event()
    attempts = 0

    async def consume(event):
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            # A lost lease can request cancellation from inside a handler.
            asyncio.current_task().cancel()
            await asyncio.sleep(0)
        event.set()

    await asyncio.wait_for(
        run_resilient("consume", consume, stop, initial_delay=0.01), 1
    )
    assert attempts == 2


async def test_cancelling_the_supervisor_never_restarts_a_member():
    entered = asyncio.Event()
    attempts = 0

    async def consume(event):
        nonlocal attempts
        attempts += 1
        entered.set()
        await event.wait()

    task = asyncio.create_task(run_resilient("consume", consume, asyncio.Event()))
    await asyncio.wait_for(entered.wait(), 1)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await asyncio.wait_for(task, 1)
    assert attempts == 1
