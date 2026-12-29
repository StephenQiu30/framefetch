"""Bounded dependency probes used by the API readiness endpoint."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable

import httpx
from sqlalchemy import bindparam, text
from sqlalchemy.ext.asyncio import AsyncEngine

import app.models  # noqa: F401  # Register the complete SQLAlchemy metadata graph.
from app.core.config import Settings
from app.core.db import Base

AsyncCheck = Callable[[], Awaitable[None]]
EXPECTED_DATABASE_TABLES = frozenset(Base.metadata.tables)
_DOWNLOAD_EXECUTION_COLUMNS = {
    ("download_jobs", "execution_context"): "jsonb",
    ("download_jobs", "execution_context_attempt"): "integer",
    ("download_intents", "generation"): "integer",
    ("download_intents", "execution_context"): "jsonb",
    ("download_intents", "latest_failure"): "jsonb",
}
_EXECUTION_TABLES = frozenset(table for table, _ in _DOWNLOAD_EXECUTION_COLUMNS)
_SCHEMA_QUERY = text(
    """
    SELECT t.tablename, c.column_name, c.data_type
    FROM pg_catalog.pg_tables AS t
    LEFT JOIN information_schema.columns AS c
      ON c.table_schema = t.schemaname AND c.table_name = t.tablename
     AND c.table_name IN :execution_tables
    WHERE t.schemaname = current_schema() AND t.tablename IN :expected_tables
    """
).bindparams(
    bindparam("expected_tables", expanding=True),
    bindparam("execution_tables", expanding=True),
)


async def assert_download_execution_schema(engine: AsyncEngine) -> None:
    """Fail process startup before API traffic or download queue consumers run."""
    await _assert_schema(engine, _EXECUTION_TABLES)


async def _assert_schema(engine: AsyncEngine, expected: frozenset[str]) -> None:
    async with engine.connect() as connection:
        result = await connection.execute(
            _SCHEMA_QUERY,
            {
                "expected_tables": tuple(sorted(expected)),
                "execution_tables": tuple(sorted(_EXECUTION_TABLES)),
            },
        )
        columns = {(table, name): kind for table, name, kind in result}
    if any(
        columns.get(key) != kind for key, kind in _DOWNLOAD_EXECUTION_COLUMNS.items()
    ):
        raise RuntimeError("database download execution schema is incompatible")
    if missing := expected - {table for table, _ in columns}:
        raise RuntimeError(
            f"database schema is incomplete: {', '.join(sorted(missing))}"
        )


class RuntimeReadiness:
    def __init__(
        self,
        checks: tuple[AsyncCheck, ...],
        client: httpx.AsyncClient,
        *,
        timeout_seconds: float,
    ) -> None:
        self._checks = checks
        self._client = client
        self._timeout_seconds = timeout_seconds
        self._pending: asyncio.Task[bool] | None = None
        self._closed = False

    async def check(self) -> bool:
        if self._closed:
            return False
        if self._pending is None or self._pending.done():
            self._pending = asyncio.create_task(self._probe())
        # A disconnected caller must not cancel the shared probe.
        try:
            return await asyncio.shield(self._pending)
        except asyncio.CancelledError:
            caller = asyncio.current_task()
            if self._closed and caller is not None and not caller.cancelling():
                return False
            raise

    async def _probe(self) -> bool:
        try:
            async with asyncio.timeout(self._timeout_seconds):
                results = await asyncio.gather(
                    *(check() for check in self._checks),
                    return_exceptions=True,
                )
        except TimeoutError:
            return False
        return all(result is None for result in results)

    async def close(self) -> None:
        self._closed = True
        if self._pending is not None:
            self._pending.cancel()
            await asyncio.gather(self._pending, return_exceptions=True)
        await self._client.aclose()


def build_runtime_readiness(
    settings: Settings,
    engine: AsyncEngine,
    *,
    client: httpx.AsyncClient | None = None,
    redis_check: AsyncCheck | None = None,
) -> RuntimeReadiness:
    http_client = client or httpx.AsyncClient(
        timeout=settings.readiness_timeout_seconds,
        follow_redirects=False,
    )
    minio_scheme = "https" if settings.minio_internal_secure else "http"
    minio_url = (
        f"{minio_scheme}://{settings.minio_endpoint.rstrip('/')}/minio/health/live"
    )

    async def database_check() -> None:
        await _assert_schema(engine, EXPECTED_DATABASE_TABLES)

    async def http_check(url: str) -> None:
        response = await http_client.get(url)
        response.raise_for_status()

    checks: list[AsyncCheck] = [
        database_check,
        lambda: http_check(minio_url),
    ]
    # Media Runner and analysis worker health are feature-level information.
    # Core APIs stay available while media services recover.
    if redis_check is not None:
        checks.append(redis_check)
    return RuntimeReadiness(
        tuple(checks),
        http_client,
        timeout_seconds=settings.readiness_timeout_seconds,
    )
