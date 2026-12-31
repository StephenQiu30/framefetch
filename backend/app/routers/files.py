"""Stream an already authorized and verified object through the local API."""

from collections.abc import Iterator
from contextlib import closing
from uuid import UUID

from fastapi import HTTPException
from fastapi.responses import StreamingResponse

from app.services import storage


def mp4(resource_id: UUID, key: str, size: int) -> StreamingResponse:
    """Share the delivery path without sharing download and import state."""
    try:
        stream = storage.read(key)
    except storage.StorageError as exc:
        raise HTTPException(503, "object_unavailable") from exc

    def chunks() -> Iterator[bytes]:
        with closing(stream):
            yield from stream.iter_chunks(1024**2)

    return StreamingResponse(
        chunks(),
        media_type="video/mp4",
        headers={
            "Cache-Control": "private, no-store",
            "Content-Length": str(size),
            "Content-Disposition": f'attachment; filename="{resource_id}.mp4"',
            "X-Content-Type-Options": "nosniff",
        },
    )
