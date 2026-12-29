from __future__ import annotations

import asyncio
from contextlib import suppress
from typing import Protocol
from uuid import UUID

from app.services.imports.models import ImportDisposition
from app.services.imports.rules.enums import ContentKind
from app.workers.imports.message import (
    ImportMessageError,
    parse_import_verify_requested,
)


class ImportHandler(Protocol):
    async def execute(
        self,
        resource_id: UUID,
        content_kind: ContentKind,
        attempt: int,
        expected_version: int,
    ) -> ImportDisposition: ...


class Delivery(Protocol):
    body: bytes

    @property
    def redelivered(self) -> bool | None: ...

    async def ack(self) -> None: ...

    async def nack(self, *, requeue: bool) -> None: ...


async def process_delivery(message: Delivery, handler: ImportHandler) -> None:
    try:
        requested = parse_import_verify_requested(message.body)
    except ImportMessageError:
        await message.nack(requeue=False)
        return
    try:
        disposition = await handler.execute(
            requested.resource_id,
            requested.content_kind,
            requested.attempt,
            requested.version,
        )
    except asyncio.CancelledError:
        with suppress(Exception):
            await asyncio.shield(message.nack(requeue=True))
        raise
    except Exception:
        await message.nack(requeue=not bool(message.redelivered))
        return
    if disposition is ImportDisposition.ACK:
        await message.ack()
    else:
        await message.nack(requeue=not bool(message.redelivered))
