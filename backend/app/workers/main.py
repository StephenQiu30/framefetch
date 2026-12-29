"""Run with: python -m app.workers.main.

One process owns every containerized background loop: Outbox dispatch, link
inspection and downloads, imports, report publication and log retention.
Each component is supervised on its own, so one failing loop restarts without
stopping the others. The analysis worker and the media Runner stay separate
processes because they hold different credentials and trust boundaries.
"""

from __future__ import annotations

import asyncio
import hashlib
import os
import socket
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from functools import cache
from typing import Protocol

from app.core.config import Settings, get_settings_for_role
from app.core.db import create_engine, create_session_factory
from app.core.supervision import Component, install_signal_handlers, run_resilient
from app.integrations.object_storage import MinioObjectStorage
from app.repositories.operation_logs import OperationLogStore
from app.workers.download import runtime as download
from app.workers.imports import runtime as imports
from app.workers.operation_log_retention import OperationLogRetention
from app.workers.outbox import runtime as outbox
from app.workers.report import runtime as report
from sqlalchemy.ext.asyncio import AsyncEngine


class WorkerComponent(Protocol):
    async def serve(self, stop: asyncio.Event) -> None: ...

    async def close(self) -> None: ...


def _managed(factory: Callable[[], WorkerComponent]) -> Component:
    async def serve(stop: asyncio.Event) -> None:
        component = factory()
        try:
            await component.serve(stop)
        finally:
            await component.close()

    return serve


def build_components(settings: Settings, engine: AsyncEngine) -> dict[str, Component]:
    identity = _process_identity()

    @cache
    def storage() -> MinioObjectStorage:
        # Only the worker's internal storage credential is shared here.
        return MinioObjectStorage(settings)

    async def retain_logs(stop: asyncio.Event) -> None:
        await OperationLogRetention(
            OperationLogStore(create_session_factory(engine)),
            clock=lambda: datetime.now(UTC),
            retention=timedelta(days=settings.operation_log_retention_days),
            interval=settings.operation_log_purge_interval_seconds,
            batch_size=settings.operation_log_purge_batch_size,
        ).run(stop)

    return {
        "operation-logs": retain_logs,
        "outbox": _managed(
            lambda: outbox.build_runtime(
                settings, engine, publisher_id=f"outbox-{identity}"
            )
        ),
        "download": _managed(
            lambda: download.build_runtime(settings, engine, storage=storage())
        ),
        "import": _managed(
            lambda: imports.build_runtime(settings, engine, storage=storage())
        ),
        "report": _managed(
            lambda: report.build_runtime(
                settings, engine, worker_id=f"report-{identity}", storage=storage()
            )
        ),
    }


async def run() -> None:
    settings = get_settings_for_role("worker")
    engine = create_engine(settings.database_url)
    try:
        components = build_components(settings, engine)
        stop = asyncio.Event()
        install_signal_handlers(stop)
        async with asyncio.TaskGroup() as tasks:
            for name, serve in components.items():
                tasks.create_task(
                    run_resilient(name, serve, stop), name=f"worker-{name}"
                )
    finally:
        await engine.dispose()


def _process_identity() -> str:
    hostname = socket.gethostname()
    digest = hashlib.sha256(hostname.encode()).hexdigest()[:12]
    return f"{hostname[:64]}-{digest}-{os.getpid()}"


def main() -> None:
    asyncio.run(run())


if __name__ == "__main__":
    main()
