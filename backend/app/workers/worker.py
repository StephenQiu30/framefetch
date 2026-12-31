"""Coordinate a single download attempt and report its outcome."""

import json
import logging
import os
import signal
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from uuid import UUID

from confluent_kafka import Consumer

from app.config import BrokerSettings, limits
from app.db.session import check_database
from app.services import imports, storage, tasks
from app.workers import imports as import_worker

logger = logging.getLogger(__name__)


def execute(
    job_id: UUID, event_id: UUID, url: str, selection: str | None = None
) -> None:
    """Keep temporary URLs, media bytes and tools out of the task module."""
    settings = limits()
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "video.mp4"
        deadline = time.monotonic() + settings.timeout_seconds
        source = url
        for stage in ("resolve", "download", "review"):
            try:
                child = subprocess.run(
                    [sys.executable, "-m", "app.media.pipeline"],
                    input=json.dumps(
                        [source, str(path), settings.max_bytes, selection]
                    ),
                    text=True,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.DEVNULL,
                    env={
                        "PATH": os.environ["PATH"],
                        "XDG_CACHE_HOME": folder,
                        "ALLOW_FAKE_DNS": str(int(settings.allow_fake_dns)),
                    },
                    timeout=max(0, deadline - time.monotonic()),
                    check=True,
                )
                evidence = json.loads(child.stdout)
            except (subprocess.SubprocessError, ValueError, OSError):
                tasks.finish(
                    job_id,
                    event_id,
                    error="media_interrupted",
                    retryable=True,
                    stage=stage,
                )
                return
            if "error" in evidence:
                tasks.finish(job_id, event_id, **evidence)
                return
            if stage == "download":
                media = evidence
                review = tasks.review_required(job_id, event_id)
                if review is None:
                    return
                if not review:
                    break
                # Resolve the same public work again to detect a withdrawn
                # download grant or changed selection before registration.
                source = url
            else:
                if not tasks.bind(job_id, event_id, evidence["fingerprint"]):
                    return
                selection = evidence["fingerprint"]
                source = evidence
        try:
            receipt = storage.store(path, f"videos/{job_id}/{event_id}.mp4")
        except storage.StorageError:
            tasks.finish(
                job_id,
                event_id,
                error="storage_failed",
                retryable=True,
                stage="storage",
            )
            return
        tasks.finish(job_id, event_id, result={**media, **receipt})


def run() -> None:
    """Commit offsets only after the transactional claim."""
    broker = BrokerSettings()
    settings = limits()
    storage.settings()
    check_database()
    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    consumer = Consumer(
        {
            "bootstrap.servers": broker.kafka,
            "group.id": broker.kafka_topic,
            "auto.offset.reset": "earliest",
            "enable.auto.commit": False,
            "max.poll.interval.ms": (settings.timeout_seconds + 180) * 1000,
        }
    )
    consumer.subscribe([broker.kafka_topic])
    next_cleanup = 0.0
    try:
        while not stop.is_set():
            tasks.recover()
            if time.monotonic() >= next_cleanup:
                next_cleanup = time.monotonic() + 5
                try:
                    imports.maintain()
                except storage.StorageError:
                    logger.warning("Private import cleanup deferred")
            msg = consumer.poll(1)
            if msg is None or msg.error():
                continue
            try:
                job_id = UUID((msg.key() or b"").decode())
                event_id = UUID((msg.value() or b"").decode())
            except ValueError:
                logger.warning("Invalid event at offset %d", msg.offset())
                consumer.commit(message=msg, asynchronous=False)
                continue
            claim = tasks.claim(job_id, event_id)
            item = (
                None
                if claim
                else imports.claim(job_id, event_id, settings.timeout_seconds)
            )
            consumer.commit(message=msg, asynchronous=False)
            if claim:
                execute(job_id, event_id, *claim)
            elif item:
                import_worker.execute(item)
    finally:
        consumer.close()


if __name__ == "__main__":
    run()
