"""Owner-only uploads. The workbench authenticates its one private instance."""

import hashlib
import secrets
from functools import cache
from typing import Annotated, Literal, cast
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from pydantic import ValidationError
from starlette.requests import ClientDisconnect

from app.config import ImportSettings
from app.imports import schemas
from app.imports import service as imports
from app.imports.models import VideoImport
from app.shared import delivery, storage
from app.shared.schemas import FileSummary

router = APIRouter(prefix="/api/imports", include_in_schema=False)


@cache
def settings() -> ImportSettings:
    return ImportSettings()


def _owner(request: Request, response: Response) -> bytes:
    key = settings().framefetch_import_key
    secret = key.get_secret_value().encode() if key else b""
    if not secret:
        raise HTTPException(404, "imports_disabled")
    auth = request.headers.getlist("authorization")
    if (
        len(auth) != 1
        or request.url.query
        or "content-encoding" in request.headers
        or "origin" in request.headers
        or "cookie" in request.headers
        or not secrets.compare_digest(auth[0].encode(), b"Bearer " + secret)
    ):
        raise HTTPException(403, "forbidden")
    response.headers["Cache-Control"] = "private, no-store"
    return hashlib.sha256(secret).digest()


Owner = Annotated[bytes, Depends(_owner)]


def _receipt(item: VideoImport) -> schemas.ImportReceipt:
    return schemas.ImportReceipt(
        id=item.id,
        status=cast(
            Literal["uploading", "queued", "checking", "ready", "failed"],
            item.status,
        ),
        size=item.size,
        received=item.received,
        error=item.error,
        result=FileSummary.model_validate(item.result) if item.result else None,
        audio=item.result.get("audio") if item.result else None,
        fps=item.result.get("fps") if item.result else None,
    )


def _limit() -> int:
    return min(settings().max_bytes, imports.PART_BYTES * imports.MAX_PARTS)


async def _bounded(request: Request, mime: str, limit: int) -> bytes:
    if request.headers.get("content-type", "").split(";")[0] != mime:
        raise HTTPException(415, "invalid_type")
    data = bytearray()
    try:
        async for block in request.stream():
            if len(data) + len(block) > limit:
                raise HTTPException(413, "too_large")
            data.extend(block)
    except ClientDisconnect as exc:
        raise HTTPException(400, "interrupted") from exc
    return bytes(data)


@router.get("")
def inventory(owner: Owner) -> schemas.ImportInventory:
    used, items = imports.inventory(owner)
    return schemas.ImportInventory(
        part_bytes=imports.PART_BYTES,
        max_bytes=_limit(),
        available_bytes=max(settings().import_quota_bytes - used, 0),
        items=[_receipt(item) for item in items],
    )


@router.post("")
async def start(request: Request, owner: Owner) -> schemas.ImportReceipt:
    raw = await _bounded(request, "application/json", 160 * 1024)
    try:
        data = schemas.ImportRequest.model_validate_json(raw)
    except ValidationError as exc:
        raise HTTPException(422, "invalid_request") from exc
    if not data.confirmed:
        raise HTTPException(422, "confirmation_required")
    if data.size > _limit():
        raise HTTPException(413, "too_large")
    if len(data.parts) != imports.part_count(data.size):
        raise HTTPException(422, "invalid_parts")
    try:
        item = await run_in_threadpool(
            imports.start,
            owner,
            data.id,
            data.size,
            data.parts,
            settings().import_quota_bytes,
        )
    except imports.Conflict as exc:
        raise HTTPException(409, "conflict") from exc
    except imports.QuotaExceeded as exc:
        raise HTTPException(507, "quota_exceeded") from exc
    return _receipt(item)


@router.put("/{item_id}/parts/{part}")
async def put_part(
    item_id: UUID, part: int, request: Request, owner: Owner
) -> schemas.ImportReceipt:
    data = await _bounded(
        request, "application/octet-stream", imports.PART_BYTES
    )
    try:
        item = await run_in_threadpool(
            imports.receive, owner, item_id, part, data
        )
    except LookupError as exc:
        raise HTTPException(404, "unknown_import") from exc
    except imports.Conflict as exc:
        raise HTTPException(409, "conflict") from exc
    except storage.StorageError as exc:
        raise HTTPException(503, "storage_failed") from exc
    return _receipt(item)


@router.delete("/{item_id}")
@router.delete("/{item_id}/file")
def cancel(request: Request, item_id: UUID, owner: Owner) -> Response:
    try:
        imports.cancel(
            owner, item_id, delete_file=request.url.path.endswith("/file")
        )
    except LookupError as exc:
        raise HTTPException(404, "unknown_import") from exc
    except imports.Conflict as exc:
        raise HTTPException(409, "conflict") from exc
    return Response(status_code=204)


@router.get("/{item_id}/file")
def file(item_id: UUID, owner: Owner) -> StreamingResponse:
    try:
        result = imports.ready(owner, item_id)
    except LookupError as exc:
        raise HTTPException(404, "unknown_import") from exc
    except imports.Conflict as exc:
        raise HTTPException(409, "not_ready") from exc
    return delivery.mp4(item_id, result["key"], result["size"])
