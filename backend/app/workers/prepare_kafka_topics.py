"""Validate missing Framefetch topics. Only --apply can create them."""

from __future__ import annotations

import argparse
import asyncio
import logging

from aiokafka.admin import AIOKafkaAdminClient, NewTopic  # type: ignore[import-untyped]
from aiokafka.errors import TopicAlreadyExistsError  # type: ignore[import-untyped]
from app.core.config import KafkaSettings
from app.workers.check_kafka import admin, issues, required_partitions
from app.workers.kafka_storage import broker_config, check_storage


async def prepare(
    client: AIOKafkaAdminClient,
    required: dict[str, int],
    *,
    apply: bool = False,
    container: str | None = None,
) -> list[str]:
    if container is not None:
        storage_errors = await check_storage(client, container)
        if storage_errors:
            return storage_errors
    metadata = await client.describe_topics()
    existing = {item["topic"] for item in metadata}
    missing = {name: count for name, count in required.items() if name not in existing}
    if not missing:
        return issues(required, metadata)
    cluster = await client.describe_cluster()
    controller = cluster["controller_id"]
    if controller not in {broker["node_id"] for broker in cluster["brokers"]}:
        return ["Kafka controller unavailable"]
    config = await broker_config(client, controller, "default.replication.factor")
    replicas = int(config.get("default.replication.factor") or 0)
    if not 1 <= replicas <= len(cluster["brokers"]):
        return ["Kafka default replication factor unavailable or unsatisfied"]
    plan = [NewTopic(name, count, replicas) for name, count in missing.items()]
    response = await client.create_topics(plan, validate_only=not apply)
    receipts = {name: code for name, code, *_ in response.topic_errors}
    problems = []
    for name in missing:
        if name not in receipts:
            problems.append(f"{name} no receipt")
        elif receipts[name] not in (0, TopicAlreadyExistsError.errno):
            problems.append(f"{name} rejected code={receipts[name]}")
    if apply:
        # A concurrent deploy may have created a topic at a different capacity.
        problems.extend(issues(required, await client.describe_topics()))
    else:
        present = {name: count for name, count in required.items() if name in existing}
        problems.extend(issues(present, metadata))
    return problems


async def run(*, apply: bool, container: str | None = None) -> list[str]:
    settings = KafkaSettings()
    async with admin(settings) as client:
        return await prepare(
            client, required_partitions(settings), apply=apply, container=container
        )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--container", help="Verify local KRaft storage before planning"
    )
    parser.add_argument(
        "--apply", action="store_true", help="Create only missing topics"
    )
    args = parser.parse_args()
    logging.getLogger("aiokafka").setLevel(logging.CRITICAL)
    try:
        problems = asyncio.run(run(apply=args.apply, container=args.container))
    except Exception as error:
        print(f"Kafka preparation failed ({type(error).__name__})")
        return 2
    if problems:
        print(*problems, sep="\n")
        return 1
    if args.apply:
        print(
            "Kafka topic capacity verified. Run check_kafka to check consumer groups."
        )
    else:
        print("Kafka topic plan validated. No topics created.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
