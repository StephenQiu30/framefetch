"""Shared lifecycle for background services and individual Kafka members."""

from __future__ import annotations

import asyncio
import logging
import signal
from collections.abc import Awaitable, Callable

_log = logging.getLogger(__name__)

Component = Callable[[asyncio.Event], Awaitable[None]]


def install_signal_handlers(stop: asyncio.Event) -> None:
    loop = asyncio.get_running_loop()
    for requested_signal in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(requested_signal, stop.set)
        except NotImplementedError:
            pass


async def run_resilient(
    name: str,
    component: Component,
    stop: asyncio.Event,
    *,
    initial_delay: float = 1.0,
) -> None:
    """Keep one component running until stop; a failure restarts only it."""
    delay = initial_delay
    supervisor = asyncio.current_task()
    while not stop.is_set():
        try:
            # Lease monitors can cancel the execution task from inside a handler.
            # Keep that cancellation separate from a shutdown of the supervisor.
            await asyncio.ensure_future(component(stop))
            if stop.is_set():
                return
        except asyncio.CancelledError:
            if supervisor is None or supervisor.cancelling() or stop.is_set():
                raise
            _log.warning("component %s interrupted; restarting", name)
        except Exception as exc:
            _log.warning(
                "component %s failed (%s); restarting", name, type(exc).__name__
            )
        try:
            await asyncio.wait_for(stop.wait(), timeout=delay)
        except TimeoutError:
            delay = min(delay * 2, 30.0)


async def supervise_group(stop: asyncio.Event, *components: Component) -> None:
    """A component can stop siblings in its group, never the entire process."""
    local = asyncio.Event()

    async def run(component: Component) -> None:
        try:
            await component(local)
        finally:
            local.set()

    async def forward() -> None:
        await stop.wait()
        local.set()

    async with asyncio.TaskGroup() as tasks:
        waiter = tasks.create_task(forward())
        for component in components:
            tasks.create_task(run(component))
        await local.wait()
        waiter.cancel()
