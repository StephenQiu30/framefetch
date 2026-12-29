"""Exercise only the DLQ upgrade, with no public schema on the search path."""

from pathlib import Path
from uuid import uuid4

import pytest
from asyncpg import RaiseError
from sqlalchemy import text
from tests.postgres import isolated_postgres_engine

SQL = (Path(__file__).resolve().parents[2] / "sql/schema.sql").read_text("utf-8")
TABLE = SQL.index("CREATE TABLE IF NOT EXISTS kafka_dlq_replays")
UPGRADE = SQL[
    SQL.rindex("DO $$", 0, TABLE) : SQL.index(
        "CREATE TABLE IF NOT EXISTS operational_counters", TABLE
    )
]
LEGACY = SQL[TABLE : SQL.index("\n);", TABLE) + 3].replace("kafka_dlq", "rabbitmq_dlq")


async def test_upgrade_keeps_other_schemas_audit_tables_intact():
    async with isolated_postgres_engine() as engine:
        async with engine.begin() as connection:
            owner = await connection.scalar(text("SELECT current_schema()"))
            raw = (await connection.get_raw_connection()).driver_connection
            await raw.execute(LEGACY)
        async with isolated_postgres_engine() as other, other.connect() as target:
            current = await target.scalar(text("SELECT current_schema()"))
            driver = (await target.get_raw_connection()).driver_connection
            await driver.execute(f'SET LOCAL search_path TO "{current}", "{owner}"')
            await driver.execute(UPGRADE)
            assert await driver.fetchval(
                "SELECT to_regclass($1) IS NOT NULL", f"{owner}.rabbitmq_dlq_replays"
            )
            assert await driver.fetchval(
                "SELECT to_regclass($1) IS NOT NULL", f"{current}.kafka_dlq_replays"
            )


async def test_upgrade_preserves_replays_and_constraint_names_on_reapplication():
    async with isolated_postgres_engine() as engine, engine.begin() as connection:
        await connection.execute(text("SELECT 1"))
        driver = (await connection.get_raw_connection()).driver_connection
        await driver.execute(LEGACY)
        event = uuid4()
        await driver.execute(
            """INSERT INTO rabbitmq_dlq_replays
            (id, source_queue, original_event_id, replay_event_id,
             replay_count, actor, reason, status)
            VALUES ($1, 'video.download.dead', $2, $3, 1, 'test', 'retry', 'published')
            """,
            uuid4(),
            event,
            uuid4(),
        )
        for _ in range(2):
            await driver.execute(UPGRADE)
        assert (
            await driver.fetchval("SELECT original_event_id FROM kafka_dlq_replays")
            == event
        )
        assert not await driver.fetchval(
            """SELECT EXISTS (SELECT 1 FROM pg_constraint
               WHERE conrelid='kafka_dlq_replays'::regclass
               AND conname LIKE '%rabbitmq%')"""
        )


async def test_upgrade_stops_if_two_replay_histories_need_reconciliation():
    async with isolated_postgres_engine() as engine, engine.connect() as connection:
        await connection.execute(text("SELECT 1"))
        driver = (await connection.get_raw_connection()).driver_connection
        await driver.execute(UPGRADE)
        await driver.execute(LEGACY)
        with pytest.raises(RaiseError, match="conflicting dead-letter replay tables"):
            await driver.execute(UPGRADE)
