"""Advertise a worker only while its Kafka consumer owns a partition."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable


class WorkerHeartbeat:
    def __init__(
        self,
        *,
        register: Callable[[], Awaitable[None]],
        unregister: Callable[[], Awaitable[None]],
        interval: float,
        ready: Callable[[], bool],
    ) -> None:
        if interval <= 0:
            raise ValueError("worker heartbeat interval must be positive")
        self._register = register
        self._unregister = unregister
        self._interval = interval
        self._ready = ready
        self._registered = False

    async def tick(self) -> None:
        if not self._ready():
            await self.close()
            return
        # A failed acknowledgement can still mean a committed heartbeat.
        self._registered = True
        await self._register()

    async def run(self, stop: asyncio.Event) -> None:
        while not stop.is_set():
            await self.tick()
            try:
                await asyncio.wait_for(stop.wait(), self._interval)
            except TimeoutError:
                continue

    async def close(self) -> None:
        if self._registered:
            await self._unregister()
            self._registered = False
