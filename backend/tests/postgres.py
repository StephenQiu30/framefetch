from __future__ import annotations

import re
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from uuid import uuid4

from asyncpg import Connection
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine
from sqlalchemy.schema import CreateSchema, DropSchema

ROOT_ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


@asynccontextmanager
async def schema_connection(
    engine: AsyncEngine,
) -> AsyncIterator[tuple[Connection, str]]:
    """Run the SQL script's own transaction only inside a fresh test schema."""
    async with engine.connect() as connection:
        driver = (await connection.get_raw_connection()).driver_connection
        schemas = await driver.fetchval("SELECT current_schemas(false)")
        if len(schemas) != 1 or not re.fullmatch(r"test_[0-9a-f]{32}", schemas[0]):
            raise RuntimeError("isolated schema required")
        try:
            yield driver, schemas[0]
        finally:
            if driver.is_in_transaction():
                await driver.execute("ROLLBACK")


async def apply_schema(engine: AsyncEngine, sql: str) -> None:
    async with schema_connection(engine) as (driver, _):
        await driver.execute(sql)


class TestDatabaseSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ROOT_ENV_FILE,
        extra="ignore",
        case_sensitive=False,
    )

    test_database_url: str | None = None
    database_url: str = ""

    @property
    def resolved_url(self) -> str:
        if not (self.test_database_url or self.database_url):
            raise RuntimeError("Configure TEST_DATABASE_URL or root DATABASE_URL")
        return self.test_database_url or self.database_url


@asynccontextmanager
async def isolated_postgres_engine() -> AsyncIterator[AsyncEngine]:
    database_url = TestDatabaseSettings().resolved_url
    if make_url(database_url).drivername != "postgresql+asyncpg":
        raise RuntimeError("TEST_DATABASE_URL must use postgresql+asyncpg")
    schema = f"test_{uuid4().hex}"
    admin = create_async_engine(database_url, isolation_level="AUTOCOMMIT")
    try:
        async with admin.connect() as connection:
            await connection.execute(CreateSchema(schema))
        engine = create_async_engine(
            database_url,
            pool_pre_ping=True,
            # Do not fall back to public: SQLAlchemy's table-existence probe
            # follows search_path and would otherwise reuse deployment tables.
            connect_args={"server_settings": {"search_path": schema}},
        )
        try:
            yield engine
        finally:
            await engine.dispose()
    finally:
        async with admin.connect() as connection:
            await connection.execute(DropSchema(schema, cascade=True, if_exists=True))
        await admin.dispose()
