"""HTTP operations for submission, inspection and streaming."""

from collections.abc import Iterator
from contextlib import closing
from uuid import UUID

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from app import schemas
from app.db.models import Job
from app.services import storage, tasks

router = APIRouter(
    prefix="/api/downloads", responses={422: {"model": schemas.Error}}
)


@router.post("", status_code=202)
def create(link: schemas.Link) -> schemas.Accepted:
    """Return an identifier after the database commits."""
    return schemas.Accepted(id=tasks.submit(link.url), status="queued")


def _job(job_id: UUID) -> Job:
    job = tasks.lookup(job_id)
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
        status=job.status,
        retries=job.retries,
        error=job.error,
        failures=job.failures or [],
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
def file(job_id: UUID) -> StreamingResponse:
    """Only serve an object referenced by a committed success."""
    job = _job(job_id)
    if job.status != "completed":
        raise HTTPException(409, "file_not_ready")
    try:
        body = storage.read(job.result["key"])
    except storage.StorageError as exc:
        raise HTTPException(503, "object_unavailable") from exc

    def chunks() -> Iterator[bytes]:
        with closing(body):
            yield from body.iter_chunks(1024**2)

    return StreamingResponse(
        chunks(),
        media_type="video/mp4",
        headers={
            "Content-Length": str(job.result["size"]),
            "Content-Disposition": f'attachment; filename="{job_id}.mp4"',
        },
    )
