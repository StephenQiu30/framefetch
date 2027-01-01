"""HTTP operations for submission, inspection and streaming."""

import os
import secrets
from typing import Literal, cast
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import StreamingResponse

from app.downloads import schemas
from app.downloads import service as downloads
from app.downloads.models import Job
from app.shared import delivery

router = APIRouter(
    prefix="/api/downloads", responses={422: {"model": schemas.Error}}
)


@router.get("")
def recent(
    request: Request, response: Response
) -> list[schemas.RecentDownload]:
    """List the latest successful downloads only for an explicitly dedicated owner instance."""
    response.headers["Cache-Control"] = "private, no-store"
    key = os.environ.get("FRAMEFETCH_SINGLE_OWNER_HISTORY_KEY", "")
    supplied = request.headers.get("x-framefetch-history", "")
    if len(key) < 32 or not secrets.compare_digest(
        key.encode(), supplied.encode()
    ):
        raise HTTPException(403, "history_unavailable")
    return [
        schemas.RecentDownload.model_validate(row) for row in downloads.recent()
    ]


@router.post("", status_code=202)
def create(link: schemas.Link) -> schemas.Accepted:
    """Return an identifier after the database commits."""
    return schemas.Accepted(id=downloads.submit(link.url), status="queued")


def _job(job_id: UUID) -> Job:
    job = downloads.lookup(job_id)
    if not job:
        raise HTTPException(404, "unknown_download")
    return job


@router.get("/{job_id}", responses={404: {"model": schemas.Error}})
def status(job_id: UUID) -> schemas.Download:
    """Never return raw source URLs or private storage identifiers."""
    job = _job(job_id)
    result = job.result or {}
    return schemas.Download(
        id=job.id,
        status=cast(
            Literal["queued", "running", "completed", "failed"], job.status
        ),
        retries=job.retries,
        error=job.error,
        failures=[
            schemas.Failure.model_validate(item)
            for item in (job.failures or [])
        ],
        delivery=result.get("delivery"),
        fps=result.get("fps"),
        result=schemas.FileSummary.model_validate(result) if result else None,
    )


@router.get(
    "/{job_id}/file",
    response_class=StreamingResponse,
    responses={
        200: {
            "content": {
                "video/mp4": {"schema": {"type": "string", "format": "binary"}}
            }
        },
        404: {"model": schemas.Error},
        409: {"model": schemas.Error},
        503: {"model": schemas.Error},
    },
)
def file(job_id: UUID, request: Request) -> StreamingResponse:
    """Only serve an object referenced by a committed success."""
    job = _job(job_id)
    if job.status != "completed" or not job.result:
        raise HTTPException(409, "file_not_ready")
    return delivery.mp4(
        job_id,
        job.result["key"],
        job.result["size"],
        request.headers.get("range"),
    )
