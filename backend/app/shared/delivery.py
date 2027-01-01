"""Stream an already authorized and verified object through the local API."""

import re
from collections.abc import Iterator
from contextlib import closing
from uuid import UUID

from fastapi import HTTPException
from fastapi.responses import StreamingResponse

from app.shared import storage


def mp4(
    resource_id: UUID, key: str, size: int, byte_range: str | None = None
) -> StreamingResponse:
    """Share the delivery path without sharing download and import state."""
    headers = {"Accept-Ranges": "bytes"}
    length = size
    interval = None
    if byte_range:
        match = re.fullmatch(r"bytes=([0-9]{0,18})-([0-9]{0,18})", byte_range)
        if not match or not any(match.groups()):
            raise HTTPException(
                416,
                "invalid_range",
                headers={"Content-Range": f"bytes */{size}"},
            )
        left, right = match.groups()
        start = int(left) if left else max(0, size - int(right))
        end = min(size - 1, int(right)) if left and right else size - 1
        if start > end:
            raise HTTPException(
                416,
                "invalid_range",
                headers={"Content-Range": f"bytes */{size}"},
            )
        length = end - start + 1
        interval = f"bytes={start}-{end}"
        headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    try:
        stream = storage.read(key, interval) if interval else storage.read(key)
    except storage.StorageError as exc:
        raise HTTPException(503, "object_unavailable") from exc

    def chunks() -> Iterator[bytes]:
        with closing(stream):
            yield from stream.iter_chunks(1024**2)

    return StreamingResponse(
        chunks(),
        status_code=206 if interval else 200,
        media_type="video/mp4",
        headers={
            "Cache-Control": "private, no-store",
            **headers,
            "Content-Length": str(length),
            "Content-Disposition": f'attachment; filename="{resource_id}.mp4"',
            "X-Content-Type-Options": "nosniff",
        },
    )
