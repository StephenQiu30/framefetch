"""Read-only deployment check. Run with python -m app.workers.check_kafka."""

from __future__ import annotations

import argparse
import asyncio
import logging
from collections.abc import AsyncIterator, Iterable
from contextlib import asynccontextmanager
from typing import Any

from aiokafka.admin import AIOKafkaAdminClient  # type: ignore[import-untyped]
from aiokafka.errors import (  # type: ignore[import-untyped]
    GroupCoordinatorNotAvailableError,
    GroupLoadInProgressError,
)
from app.core.config import KafkaSettings
from app.integrations.messaging.kafka import TOPICS, consumer_members
from app.workers.kafka_storage import check_storage


def required_partitions(settings: KafkaSettings) -> dict[str, int]:
    required = {
        topic: consumer_members(settings, event) for event, topic in TOPICS.items()
    }
    required.update({topic + ".dead": 1 for topic in TOPICS.values()})
    return required


def issues(required: dict[str, int], metadata: Iterable[dict[str, Any]]) -> list[str]:
    topics = {item["topic"]: item for item in metadata}
    problems = []
    for name, minimum in required.items():
        topic = topics.get(name)
        if topic is None:
            problems.append(f"{name} missing required={minimum}")
            continue
        partitions = topic["partitions"]
        if topic["error_code"] or any(
            p["error_code"] or p["leader"] < 0 for p in partitions
        ):
            problems.append(f"{name} unavailable")
        if len(partitions) < minimum:
            problems.append(f"{name} partitions={len(partitions)} required={minimum}")
    return problems


@asynccontextmanager
async def admin(settings: KafkaSettings) -> AsyncIterator[AIOKafkaAdminClient]:
    client = AIOKafkaAdminClient(
        bootstrap_servers=settings.kafka_bootstrap_servers, request_timeout_ms=10000
    )
    try:
        async with asyncio.timeout(40):
            await client.start()
            yield client
    finally:
        await client.close()


async def check(settings: KafkaSettings, *, container: str | None = None) -> list[str]:
    async with admin(settings) as client:
        # Named metadata requests can trigger auto-creation on some brokers.
        metadata = await client.describe_topics()
        problems = issues(required_partitions(settings), metadata)
        # Restoring group offsets can take longer than electing leaders.
        # Discard group names. This check never joins or commits to a group.
        try:
            await client.list_consumer_groups()
        except (GroupCoordinatorNotAvailableError, GroupLoadInProgressError) as exc:
            problems.append(f"consumer groups unavailable ({type(exc).__name__})")
        if container:
            problems.extend(await check_storage(client, container))
        return problems


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--container", help="Inspect local single-broker KRaft storage")
    args = parser.parse_args()
    logging.getLogger("aiokafka").setLevel(logging.CRITICAL)
    try:
        problems = asyncio.run(check(KafkaSettings(), container=args.container))
    except Exception as error:
        print(f"Kafka check failed ({type(error).__name__})")
        return 2
    if problems:
        print(*problems, sep="\n")
        return 1
    print("Kafka topics, partition leaders and group metadata available")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
