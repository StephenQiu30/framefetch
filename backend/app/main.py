"""Local HTTP contract for asynchronous single-file delivery."""

from contextlib import closing
from uuid import UUID

from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app import storage, tasks
from app.sources import check_url

router = APIRouter(prefix="/api/downloads")


class Link(BaseModel):
    """Only a public link is accepted."""

    model_config = ConfigDict(extra="forbid")
    url: str = Field(max_length=4096)

    @field_validator("url")
    @classmethod
    def validate_url(cls, value: str) -> str:
        check_url(value)
        return value


@router.post("", status_code=202)
def create(link: Link) -> dict:
    """Return an identifier after the database commits."""
    return {"id": tasks.submit(link.url), "status": "queued"}


def _job(job_id: UUID):
    job = tasks.lookup(job_id)
    if not job:
        raise HTTPException(404, "unknown_download")
    return job


@router.get("/{job_id}")
def status(job_id: UUID) -> dict:
    """Never return raw source URLs or private storage identifiers."""
    job = _job(job_id)
    result = job.result or {}
    return {
        "id": job.id,
        "status": job.status,
        "retries": job.retries,
        "error": job.error,
        "failures": job.failures or [],
        "delivery": result.get("delivery"),
        "fps": result.get("fps"),
        "result": {
            k: result[k]
            for k in ("size", "duration", "width", "height", "sha256")
        }
        if result
        else None,
    }


@router.get("/{job_id}/file")
def file(job_id: UUID) -> StreamingResponse:
    """Only serve an object referenced by a committed success."""
    job = _job(job_id)
    if job.status != "completed":
        raise HTTPException(409, "file_not_ready")
    try:
        body = storage.read(job.result["key"])
    except storage.StorageError as exc:
        raise HTTPException(503, "object_unavailable") from exc

    def chunks():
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


app = FastAPI(title="Framefetch")
app.include_router(router)


@app.exception_handler(RequestValidationError)
async def invalid_request(
    _request, _exc: RequestValidationError
) -> JSONResponse:
    """Validation failures must never echo signed links or credentials."""
    return JSONResponse(status_code=422, content={"detail": "invalid_request"})
