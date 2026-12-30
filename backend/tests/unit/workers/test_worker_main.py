from __future__ import annotations

import asyncio

import pytest
from app.core.config import Settings
from app.core.db import create_engine
from app.core.supervision import run_resilient
from app.integrations.messaging.kafka import KafkaPublisher
from app.repositories.operation_logs import OperationLogStore
from app.workers import main
from app.workers.main import build_components


@pytest.mark.asyncio
@pytest.mark.usefixtures("offline_database")
async def test_worker_process_builds_every_background_component_lazily() -> None:
    settings = Settings(
        app_env="test",
        service_role="worker",
        session_runner_base_url="http://session-runner:19100",
        _env_file=None,
    )
    # Construction must not connect: Kafka and the DB are lazy.
    engine = create_engine(settings.database_url)
    components = build_components(settings, engine)
    try:
        assert set(components) == {
            "outbox",
            "download",
            "import",
            "report",
            "operation-logs",
        }
        assert all(callable(component) for component in components.values())
    finally:
        await engine.dispose()


@pytest.mark.usefixtures("offline_database")
async def test_failed_factory_and_kafka_start_do_not_block_maintenance_or_siblings(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = Settings(app_env="test", service_role="worker", _env_file=None)
    engine = create_engine(settings.database_url)
    stopped = asyncio.Event()
    purged, failed, healthy = (asyncio.Event() for _ in range(3))
    opened, closed, clients = [], [], []
    attempts = 0

    class Runtime:
        async def serve(self, stop):
            opened.append(self)
            if len(opened) == 3:
                raise RuntimeError("restart me")
            if len(opened) == 4:
                healthy.set()
            await stop.wait()

        async def close(self):
            closed.append(self)

    def build(*args, storage, **kwargs):
        nonlocal attempts
        attempts += 1
        clients.append(storage)
        if attempts == 1:
            raise ValueError("transient construction error")
        return Runtime()

    async def offline(self):
        failed.set()
        raise ConnectionError("broker offline")

    async def purge(*args, **kwargs):
        purged.set()
        return 0

    for module in (main.download, main.imports, main.report):
        monkeypatch.setattr(module, "build_runtime", build)
    monkeypatch.setattr(KafkaPublisher, "start", offline)
    monkeypatch.setattr(OperationLogStore, "purge_before", purge)
    try:
        components = build_components(settings, engine)
        assert attempts == 0
        async with asyncio.TaskGroup() as group:
            for name, serve in components.items():
                group.create_task(
                    run_resilient(name, serve, stopped, initial_delay=0.01)
                )
            try:
                async with asyncio.timeout(2):
                    await asyncio.gather(failed.wait(), purged.wait(), healthy.wait())
                assert len(closed) == 1
                assert len({id(item) for item in clients}) == 1
            finally:
                stopped.set()
        assert len(opened) == len(closed) == 4
        assert set(opened) == set(closed)
    finally:
        await engine.dispose()
