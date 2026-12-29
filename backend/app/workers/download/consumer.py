from __future__ import annotations

import asyncio
import logging
from contextlib import suppress
from typing import Protocol

from app.services.download_execution.models import (
    DownloadRequested,
    ExecutionDisposition,
)
from app.workers.download.message import (
    DownloadMessageError,
    parse_download_requested,
)

_log = logging.getLogger(__name__)
_MAX_DELIVERY_ATTEMPTS = 2


class DownloadHandler(Protocol):
    async def execute(self, request: DownloadRequested) -> ExecutionDisposition: ...


class Delivery(Protocol):
    body: bytes

    @property
    def redelivered(self) -> bool | None: ...

    async def ack(self) -> None: ...

    async def nack(self, *, requeue: bool) -> None: ...


async def process_delivery(message: Delivery, handler: DownloadHandler) -> None:
    delivery_attempt = _delivery_attempt(message)
    replay_count = _replay_count(message)
    try:
        request = parse_download_requested(message.body)
    except DownloadMessageError:
        await _settle(
            message,
            requeue=False,
            delivery_attempt=delivery_attempt,
            replay_count=replay_count,
            outcome="dead_lettered",
        )
        return
    try:
        result = await handler.execute(request)
    except asyncio.CancelledError:
        with suppress(Exception):
            await asyncio.shield(message.nack(requeue=True))
        raise
    except Exception:
        await _settle(
            message,
            requeue=not bool(message.redelivered),
            delivery_attempt=delivery_attempt,
            replay_count=replay_count,
            outcome="requeued" if not message.redelivered else "dead_lettered",
        )
        return
    if result is ExecutionDisposition.ACK:
        await message.ack()
        _log.info(
            "download delivery acknowledged",
            extra=_observation(delivery_attempt, replay_count, "acknowledged"),
        )
    else:
        await _settle(
            message,
            requeue=not bool(message.redelivered),
            delivery_attempt=delivery_attempt,
            replay_count=replay_count,
            outcome="requeued" if not message.redelivered else "dead_lettered",
        )


async def _settle(
    message: Delivery,
    *,
    requeue: bool,
    delivery_attempt: int,
    replay_count: int,
    outcome: str,
) -> None:
    _log.warning(
        "download delivery %s",
        outcome,
        extra=_observation(delivery_attempt, replay_count, outcome),
    )
    await message.nack(requeue=requeue)


def _observation(
    delivery_attempt: int, replay_count: int, outcome: str
) -> dict[str, object]:
    return {
        "delivery_attempt": delivery_attempt,
        "delivery_attempt_budget": _MAX_DELIVERY_ATTEMPTS,
        "delivery_budget_remaining": max(0, _MAX_DELIVERY_ATTEMPTS - delivery_attempt),
        "dlq_replay_count": replay_count,
        "delivery_outcome": outcome,
    }


def _delivery_attempt(message: Delivery) -> int:
    return 2 if bool(message.redelivered) else 1


def _replay_count(message: Delivery) -> int:
    value = (getattr(message, "headers", None) or {}).get("x-replay-count", 0)
    return value if type(value) is int and 0 <= value <= 3 else 0
