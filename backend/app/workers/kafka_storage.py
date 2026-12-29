"""Read-only inspection of an existing single-node KRaft container from the host."""

from __future__ import annotations

import asyncio
import re
import subprocess
from pathlib import PurePosixPath
from typing import Any

from aiokafka.admin import AIOKafkaAdminClient  # type: ignore[import-untyped]
from aiokafka.admin.config_resource import (  # type: ignore[import-untyped]
    ConfigResource,
)


async def broker_config(
    client: AIOKafkaAdminClient,
    node: int,
    *keys: str,
) -> dict[str, str | None]:
    resource = ConfigResource("broker", str(node), dict.fromkeys(keys))
    responses = await client.describe_configs([resource])
    for response in responses:
        for error, _, _, name, entries, *_ in response.resources:
            if not error and str(name) == str(node):
                return {key: value for key, value, *_ in entries if key in keys}
    raise RuntimeError("broker configuration unavailable")


def durable_path(path: str, mounts: list[str]) -> bool:
    """Nested mounts override their parents, including read-only or tmpfs mounts."""
    target = PurePosixPath(path)
    deepest, durable = -1, False
    for mount in mounts:
        kind, writable, destination = mount.split(maxsplit=2)
        root = PurePosixPath(destination)
        if target.is_relative_to(root) and len(root.parts) > deepest:
            deepest = len(root.parts)
            durable = kind in {"bind", "volume"} and writable == "true"
    return durable


def _docker(*args: str) -> str:
    return subprocess.run(
        ["docker", *args], capture_output=True, text=True, check=True, timeout=5
    ).stdout.strip()


def _inspect(
    container: str,
    cluster: str,
    node: int,
    logs: list[str],
    metadata: str,
) -> list[str]:
    mounts = _docker(
        "inspect",
        "--type",
        "container",
        "--format",
        "{{range .Mounts}}{{println .Type .RW .Destination}}{{end}}",
        container,
    ).splitlines()
    problems = []
    for directory in dict.fromkeys([*logs, metadata]):
        if not directory.startswith("/") or ".." in PurePosixPath(directory).parts:
            raise ValueError("invalid log directory")
        real = _docker("exec", container, "readlink", "-e", "--", directory)
        if not real.startswith("/"):
            raise ValueError("unresolved log directory")
        content = _docker("exec", container, "cat", "--", real + "/meta.properties")
        properties = dict(
            line.split("=", 1) for line in content.splitlines() if "=" in line
        )
        if properties.get("cluster.id") != cluster or properties.get("node.id") != str(
            node
        ):
            return ["Kafka container identity mismatch"]
        if not durable_path(real, mounts):
            role = (
                "data and metadata"
                if directory in logs and directory == metadata
                else ("metadata" if directory == metadata else "data")
            )
            problems.append(
                f"Kafka {role} log directory lacks a writable mount: {real}"
            )
        elif directory == metadata:
            controller_log = _docker(
                "exec",
                container,
                "readlink",
                "-e",
                "--",
                real + "/__cluster_metadata-0",
            )
            if not durable_path(controller_log, mounts):
                problems.append("Kafka metadata partition lacks a writable mount")
    return problems


async def check_storage(client: AIOKafkaAdminClient, container: str) -> list[str]:
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}", container):
        raise ValueError("invalid container name")
    cluster: dict[str, Any] = await client.describe_cluster()
    if len(cluster["brokers"]) != 1 or not cluster.get("cluster_id"):
        return ["Kafka storage verification requires one identified local KRaft broker"]
    node = cluster["brokers"][0]["node_id"]
    config = await broker_config(
        client, node, "log.dirs", "log.dir", "metadata.log.dir"
    )
    if not {"log.dirs", "metadata.log.dir"} <= config.keys():
        return ["Kafka effective log configuration incomplete"]
    effective = config["log.dirs"] or config.get("log.dir")
    if not effective:
        return ["Kafka effective data log directory unavailable"]
    logs = [directory.strip() for directory in effective.split(",")]
    metadata = config["metadata.log.dir"] or logs[0]
    try:
        return await asyncio.to_thread(
            _inspect,
            container,
            cluster["cluster_id"],
            node,
            logs,
            metadata,
        )
    except (OSError, subprocess.SubprocessError, ValueError):
        return ["Kafka container storage could not be verified"]
