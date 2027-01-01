"""Assemble the HTTP app without executing media or creating tables."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.downloads import router as downloads
from app.imports import router as imports
from app.pairing import router as pairing
from app.shared import storage
from app.shared.db import check_database


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Check dependencies before accepting requests."""
    storage.settings()
    imports.settings()
    check_database()
    yield


app = FastAPI(title="Framefetch", lifespan=lifespan)
app.include_router(downloads.router)
app.include_router(imports.router)
app.include_router(pairing.router)


@app.exception_handler(RequestValidationError)
async def invalid_request(
    _request: Request, _exc: RequestValidationError
) -> JSONResponse:
    """Validation failures must never echo signed links or credentials."""
    return JSONResponse(status_code=422, content={"detail": "invalid_request"})
