from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import httpx
import pytest
from app.core.config import Settings
from app.integrations.readiness import (
    AsyncCheck,
    assert_download_execution_schema,
    build_runtime_readiness,
)
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncEngine


@asynccontextmanager
async def runtime_probe(
    handler: httpx.AsyncBaseTransport,
    engine: AsyncEngine,
    *,
    operator_runners: dict[str, str] | None = None,
    redis_check: AsyncCheck | None = None,
) -> AsyncIterator[Any]:
    client = httpx.AsyncClient(transport=handler)
    settings = Settings(
        app_env="test",
        _env_file=None,
        database_url=str(engine.url),
        runner_operator_base_urls=operator_runners or {},
        minio_endpoint="minio.test:9000",
        minio_bucket="configured-project",
        readiness_timeout_seconds=1,
    )
    probe = build_runtime_readiness(
        settings, engine, client=client, redis_check=redis_check
    )
    try:
        yield probe
    finally:
        await probe.close()


async def test_runtime_readiness_checks_database_minio_without_broker(
    postgres_engine: AsyncEngine,
) -> None:
    async def respond(request: httpx.Request) -> httpx.Response:
        assert request.method == "HEAD"
        assert request.url.path == "/configured-project"
        assert not request.url.query
        assert request.headers["authorization"].startswith("AWS4-HMAC-SHA256 ")
        assert "x-amz-date" in request.headers
        return httpx.Response(200)

    async with runtime_probe(httpx.MockTransport(respond), postgres_engine) as probe:
        assert await probe.check() is True


@pytest.mark.parametrize("status", [301, 403, 404])
async def test_live_server_with_inaccessible_bucket_is_not_ready(
    postgres_engine: AsyncEngine, status: int
) -> None:
    async def respond(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/minio/health/live":
            return httpx.Response(200)
        return httpx.Response(status, headers={"location": "https://other.test/"})

    async with runtime_probe(httpx.MockTransport(respond), postgres_engine) as probe:
        assert not await probe.check()


async def test_overlapping_probes_share_one_round_trip_without_caching_success(
    postgres_engine: AsyncEngine,
) -> None:
    queries = 0
    calls = 0
    started, release = asyncio.Event(), asyncio.Event()

    @event.listens_for(postgres_engine.sync_engine, "before_cursor_execute")
    def count_query(*_args: object) -> None:
        nonlocal queries
        queries += 1

    async def respond(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        started.set()
        await release.wait()
        return httpx.Response(200 if calls == 1 else 503)

    try:
        async with runtime_probe(
            httpx.MockTransport(respond), postgres_engine
        ) as probe:
            first = asyncio.create_task(probe.check())
            await asyncio.wait_for(started.wait(), timeout=2)
            second = asyncio.create_task(probe.check())
            await asyncio.sleep(0)
            first.cancel()
            with pytest.raises(asyncio.CancelledError):
                await first
            release.set()
            assert await second is True
            assert (queries, calls) == (1, 1)
            assert await probe.check() is False
            assert (queries, calls) == (2, 2)
    finally:
        event.remove(postgres_engine.sync_engine, "before_cursor_execute", count_query)


async def test_readiness_close_drains_pending_checks(
    postgres_engine: AsyncEngine,
) -> None:
    started, stopped = asyncio.Event(), asyncio.Event()

    async def respond(_request: httpx.Request) -> httpx.Response:
        started.set()
        try:
            await asyncio.Event().wait()
            raise AssertionError("unreachable")
        finally:
            stopped.set()

    async with runtime_probe(httpx.MockTransport(respond), postgres_engine) as probe:
        pending = asyncio.create_task(probe.check())
        await asyncio.wait_for(started.wait(), timeout=2)
        await probe.close()
        try:
            assert stopped.is_set()
            assert await pending is False
            assert await probe.check() is False
        finally:
            pending.cancel()
            await asyncio.gather(pending, return_exceptions=True)


async def test_runtime_readiness_fails_closed_without_exposing_dependency_error(
    postgres_engine: AsyncEngine,
) -> None:
    async def respond(request: httpx.Request) -> httpx.Response:
        status = 503 if request.url.host == "minio.test" else 200
        return httpx.Response(status)

    async with runtime_probe(httpx.MockTransport(respond), postgres_engine) as probe:
        assert await probe.check() is False


async def test_runtime_readiness_does_not_contact_media_runners(
    postgres_engine: AsyncEngine,
) -> None:
    seen: set[str] = set()

    async def respond(request: httpx.Request) -> httpx.Response:
        seen.add(request.url.host or "")
        return httpx.Response(200)

    async with runtime_probe(
        httpx.MockTransport(respond),
        postgres_engine,
        operator_runners={"x": "http://x-runner.test"},
    ) as probe:
        assert await probe.check() is True

    assert "runner.test" not in seen
    assert "minio.test" in seen
    assert "x-runner.test" not in seen


async def test_runtime_readiness_survives_all_runners_being_unreachable(
    postgres_engine: AsyncEngine,
) -> None:
    async def respond(request: httpx.Request) -> httpx.Response:
        if request.url.host != "minio.test":
            raise httpx.ConnectError("runner offline", request=request)
        return httpx.Response(200)

    async with runtime_probe(
        httpx.MockTransport(respond),
        postgres_engine,
        operator_runners={"x": "http://x-runner.test"},
    ) as probe:
        assert await probe.check() is True


async def test_runtime_readiness_checks_the_active_postgres_schema(
    postgres_engine: AsyncEngine,
) -> None:
    async with postgres_engine.begin() as connection:
        await connection.execute(text("DROP TABLE document_artifacts CASCADE"))

    async def respond(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200)

    async with runtime_probe(httpx.MockTransport(respond), postgres_engine) as probe:
        assert await probe.check() is False


@pytest.mark.parametrize("column", ["execution_context", "execution_context_attempt"])
async def test_runtime_readiness_rejects_missing_download_execution_column(
    postgres_engine: AsyncEngine, column: str
) -> None:
    async with postgres_engine.begin() as connection:
        await connection.execute(
            text(f"ALTER TABLE download_jobs DROP COLUMN {column}")
        )

    async with runtime_probe(
        httpx.MockTransport(lambda _: httpx.Response(200)), postgres_engine
    ) as probe:
        assert await probe.check() is False
    with pytest.raises(RuntimeError, match="download execution schema"):
        await assert_download_execution_schema(postgres_engine)


async def test_runtime_readiness_rejects_wrong_download_execution_column_type(
    postgres_engine: AsyncEngine,
) -> None:
    async with postgres_engine.begin() as connection:
        await connection.execute(
            text(
                "ALTER TABLE download_jobs ALTER COLUMN execution_context_attempt "
                "TYPE BIGINT"
            )
        )

    async with runtime_probe(
        httpx.MockTransport(lambda _: httpx.Response(200)), postgres_engine
    ) as probe:
        assert await probe.check() is False
    with pytest.raises(RuntimeError, match="download execution schema"):
        await assert_download_execution_schema(postgres_engine)


async def test_runtime_readiness_does_not_depend_on_analysis_worker(
    postgres_engine: AsyncEngine,
) -> None:
    async def respond(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200)

    async with runtime_probe(httpx.MockTransport(respond), postgres_engine) as probe:
        assert await probe.check() is True


@pytest.mark.parametrize("dependency", ["redis"])
async def test_core_dependency_failure_still_rejects_readiness(
    postgres_engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch, dependency: str
) -> None:
    async def unavailable(*_args: object, **_kwargs: object) -> None:
        raise ConnectionError("core dependency offline")

    async with runtime_probe(
        httpx.MockTransport(lambda _: httpx.Response(200)),
        postgres_engine,
        redis_check=unavailable if dependency == "redis" else None,
    ) as probe:
        assert await probe.check() is False
