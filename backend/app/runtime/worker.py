"""Consume outbox events, dispatch to domain executors and run maintenance."""

import logging
import signal
import threading
import time
from typing import Any
from uuid import UUID

from confluent_kafka import Consumer
from sqlalchemy.exc import SQLAlchemyError

from app.config import BrokerSettings, limits
from app.downloads import executor as download_executor
from app.downloads import service as downloads
from app.imports import executor as import_executor
from app.imports import service as imports
from app.imports.models import VideoImport
from app.shared import storage
from app.shared.db import check_database

logger = logging.getLogger(__name__)


def extract_target(headers: Any) -> str | None:
    """Read the explicit routing header when present."""
    for key, raw in headers or ():
        if key == "target" and raw is not None:
            return (
                raw.decode("utf-8", errors="ignore")
                if isinstance(raw, bytes)
                else str(raw)
            )
    return None


def dispatch_claim(
    target: str | None, resource_id: UUID, event_id: UUID, timeout_seconds: int
) -> tuple[tuple[str, str | None] | None, VideoImport | None]:
    """Claim strictly by explicit target header without probing other tables."""
    if target == "download":
        return downloads.claim(resource_id, event_id), None
    if target == "import":
        return None, imports.claim(resource_id, event_id, timeout_seconds)
    logger.warning("Ignoring event without valid target header")
    return None, None


def maintain_once(next_cleanup: float, now: float) -> float:
    """Recover expired downloads and run bounded import cleanup."""
    try:
        downloads.recover()
    except (SQLAlchemyError, OSError) as exc:
        logger.warning("Download recovery deferred (%s)", type(exc).__name__)
    if now >= next_cleanup:
        next_cleanup = now + 5.0
        try:
            imports.maintain()
        except storage.StorageError:
            logger.warning("Private import cleanup deferred")
        except (SQLAlchemyError, OSError) as exc:
            logger.warning(
                "Import maintenance deferred (%s)", type(exc).__name__
            )
    return next_cleanup


def _maintenance_loop(stop: threading.Event) -> None:
    """Run periodic lease recovery and object cleanup outside media execution."""
    next_cleanup = 0.0
    while not stop.is_set():
        next_cleanup = maintain_once(next_cleanup, time.monotonic())
        stop.wait(1.0)


def run() -> None:
    """Commit offsets only after the transactional claim."""
    broker = BrokerSettings()  # pyright: ignore[reportCallIssue]
    settings = limits()
    storage.settings()
    check_database()
    stop = threading.Event()
    if threading.current_thread() is threading.main_thread():
        for sig in (signal.SIGTERM, signal.SIGINT):
            signal.signal(sig, lambda *_: stop.set())
    maintainer = threading.Thread(
        target=_maintenance_loop,
        args=(stop,),
        name="framefetch-maintenance",
        daemon=True,
    )
    maintainer.start()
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
    try:
        while not stop.is_set():
            msg = consumer.poll(1)
            if msg is None or msg.error():
                continue
            try:
                resource_id = UUID((msg.key() or b"").decode())
                event_id = UUID((msg.value() or b"").decode())
            except ValueError:
                logger.warning("Invalid event at offset %d", msg.offset())
                consumer.commit(message=msg, asynchronous=False)
                continue
            target = extract_target(msg.headers())
            claim, item = dispatch_claim(
                target, resource_id, event_id, settings.timeout_seconds
            )
            consumer.commit(message=msg, asynchronous=False)
            if claim:
                download_executor.execute(resource_id, event_id, *claim)
            elif item:
                import_executor.execute(item)
    finally:
        stop.set()
        maintainer.join(timeout=5)
        consumer.close()


if __name__ == "__main__":
    run()
