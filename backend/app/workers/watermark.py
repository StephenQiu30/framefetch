"""Single-concurrency Kafka video processing worker with an isolated runtime.

Run as the host user for MPS; the same entry point supports a CUDA worker host.
No platform credentials or media URLs are passed to the processing process.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import shutil
import tempfile
from collections.abc import Coroutine
from contextlib import suppress
from functools import partial
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

from app.core.config import MediaWorkerSettings
from app.core.db import create_engine, create_session_factory
from app.core.supervision import install_signal_handlers, run_resilient
from app.integrations.messaging.envelope import EventEnvelope
from app.integrations.messaging.kafka import KafkaConsumer, KafkaDelivery
from app.integrations.object_storage import MinioObjectStorage
from app.integrations.process import (
    ProcessSupervisor,
    ProcessTimeoutError,
    tool_environment,
)
from app.repositories.watermark import MAX_OUTPUT_BYTES, WatermarkRepository
from app.workers.heartbeat import WorkerHeartbeat


async def execute_process(
    command: list[str], *, timeout: float = 1800, cancelled: asyncio.Event | None = None
) -> None:
    if cancelled is not None and cancelled.is_set():
        raise RuntimeError("processing cancelled")
    with tempfile.TemporaryDirectory(prefix="framefetch-processing-") as directory:
        cwd = Path(directory)
        environment = tool_environment(cwd)
        for name in ("CUDA_VISIBLE_DEVICES", "PYTORCH_ENABLE_MPS_FALLBACK"):
            if name in os.environ:
                environment[name] = os.environ[name]
        operation = asyncio.create_task(
            ProcessSupervisor().run(
                command, cwd=cwd, timeout_seconds=timeout, env=environment
            )
        )
        stopping = asyncio.create_task(cancelled.wait()) if cancelled else None
        try:
            if stopping is not None:
                await asyncio.wait(
                    {operation, stopping}, return_when=asyncio.FIRST_COMPLETED
                )
                if stopping.done():
                    raise RuntimeError("processing cancelled")
            if (await operation).returncode != 0:
                raise RuntimeError("processing failed")
        except ProcessTimeoutError:
            raise RuntimeError("processing timed out") from None
        finally:
            tasks = (operation, stopping) if stopping is not None else (operation,)
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)


async def settle_storage[T](operation: Coroutine[Any, Any, T]) -> T:
    """Thread-backed storage must finish before cleanup can remove its key/file."""
    pending = asyncio.create_task(operation)
    try:
        return await asyncio.shield(pending)
    except asyncio.CancelledError:
        # MinIO runs in a thread: cancelling the await does not stop a PUT.
        # Keep the lease heartbeat alive until that PUT has actually stopped.
        with suppress(Exception):
            await pending
        raise


async def execute(
    task_id: UUID,
    worker: str,
    repo: WatermarkRepository,
    storage: MinioObjectStorage,
    command: list[str],
) -> None:
    claimed = await repo.claim(task_id, worker)
    if claimed is None:
        return
    task, source = claimed
    assert task.object_key
    cancelled = asyncio.Event()
    published = False

    async def heartbeat() -> None:
        while True:
            await asyncio.sleep(20)
            try:
                alive = await repo.heartbeat_task(task.id, worker, task.attempt)
            except Exception:
                alive = False
            if not alive:
                cancelled.set()
                return

    pulse = asyncio.create_task(heartbeat())
    try:
        with tempfile.TemporaryDirectory(prefix="framefetch-watermark-") as directory:
            root = Path(directory)
            if shutil.disk_usage(root).free < MAX_OUTPUT_BYTES * 3:
                raise RuntimeError("insufficient scratch space")
            incoming, output = root / "source.mp4", root / "video.mp4"
            await settle_storage(storage.download(source.object_key, incoming))
            if incoming.stat().st_size != source.size_bytes or cancelled.is_set():
                raise RuntimeError("source unavailable")
            manifest = root / "task.json"
            manifest.write_text(
                json.dumps(
                    {
                        "source": str(incoming),
                        "output": str(output),
                        "sha256": source.sha256,
                    }
                )
            )
            await execute_process(
                [*command, "--manifest", str(manifest)], cancelled=cancelled
            )
            evidence = json.loads(output.with_suffix(".json").read_text())
            if cancelled.is_set() or not await repo.heartbeat_task(
                task.id, worker, task.attempt
            ):
                raise RuntimeError("lease lost")
            if evidence["source_sha256"] != source.sha256:
                raise RuntimeError("output validation failed")
            if evidence.get("error_code") == "unsupported_media":
                await repo.finish(
                    task.id, worker, task.attempt, error="unsupported_media"
                )
                return
            if evidence.get("unchanged"):
                published = await repo.finish(
                    task.id, worker, task.attempt, unchanged=True
                )
                return
            if not 0 < output.stat().st_size <= MAX_OUTPUT_BYTES:
                raise RuntimeError("output validation failed")
            await settle_storage(
                storage.upload_verified(
                    output,
                    task.object_key,
                    expected_size_bytes=evidence["size_bytes"],
                    sha256=evidence["sha256"],
                    content_type="video/mp4",
                )
            )
            published = await repo.finish(
                task.id,
                worker,
                task.attempt,
                size=evidence["size_bytes"],
                sha256=evidence["sha256"],
            )
    except asyncio.CancelledError:
        raise
    except Exception:
        await repo.finish(task.id, worker, task.attempt, error="processing_failed")
    finally:
        pulse.cancel()
        await asyncio.gather(pulse, return_exceptions=True)
        if not published:
            # Keep the planned key in the row until original deletion; failed
            # cleanup can always be retried and is never an untracked object.
            with suppress(Exception):
                await storage.delete(task.object_key)
                await repo.cleaned(task.object_key)
        await repo.release(task.id, worker, task.attempt)


async def serve(args: argparse.Namespace) -> None:
    command = [
        str(args.python.absolute()),
        str(Path(__file__).resolve().parents[2] / "scripts/process_watermark.py"),
        "--vsr-root",
        str(args.vsr_root.resolve()),
        "--model",
        str(args.model.resolve()),
        "--device",
        args.device,
        "--detector",
        str(args.detector.resolve()),
    ]
    await execute_process(command, timeout=120)
    settings = MediaWorkerSettings()
    engine = create_engine(settings.database_url)
    repo = WatermarkRepository(
        create_session_factory(engine), bucket=settings.minio_bucket
    )
    storage = MinioObjectStorage(settings)
    worker = f"watermark-{uuid4()}"

    stop = asyncio.Event()
    install_signal_handlers(stop)

    async def maintain(stop: asyncio.Event) -> None:
        while not stop.is_set():
            for key in await repo.recover():
                with suppress(Exception):
                    await storage.delete(key)
                    await repo.cleaned(key)
            try:
                await asyncio.wait_for(stop.wait(), timeout=30)
            except TimeoutError:
                pass

    async def consume(message: KafkaDelivery) -> None:
        try:
            event = EventEnvelope.from_bytes(message.body)
            if event.event_type != "watermark.requested" or event.payload != {
                "task_id": str(event.aggregate_id)
            }:
                raise ValueError("invalid command")
        except ValueError:
            await message.nack(requeue=False)
            return
        try:
            await execute(event.aggregate_id, worker, repo, storage, command)
        except Exception:
            await message.nack(requeue=not message.redelivered)
            return
        await message.ack()

    consumer = KafkaConsumer.for_worker(settings, "watermark.requested", consume)
    heartbeat = WorkerHeartbeat(
        ready=lambda: consumer.assigned,
        register=partial(repo.heartbeat_worker, worker),
        unregister=partial(repo.offline, worker),
        interval=30,
    )
    try:
        async with asyncio.TaskGroup() as tasks:
            tasks.create_task(consumer.run(stop))
            tasks.create_task(run_resilient("watermark-heartbeat", heartbeat.run, stop))
            tasks.create_task(run_resilient("watermark-cleanup", maintain, stop))
    finally:
        stop.set()
        try:
            await heartbeat.close()
        finally:
            await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--python", type=Path, required=True)
    parser.add_argument("--vsr-root", type=Path, required=True)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--detector", type=Path, required=True)
    parser.add_argument("--device", choices=["cpu", "mps", "cuda"], required=True)
    asyncio.run(serve(parser.parse_args()))


if __name__ == "__main__":
    main()
