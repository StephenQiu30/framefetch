"""Allowlisted public HTTP payloads for the download OpenAPI contract."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.media.sources import submission_url
from app.shared.schemas import FileSummary


class Link(BaseModel):
    """Only a public link is accepted."""

    model_config = ConfigDict(extra="forbid")
    url: str = Field(max_length=4096)

    @field_validator("url")
    @classmethod
    def validate_url(cls, value: str) -> str:
        return submission_url(value)


class Accepted(BaseModel):
    """Receipt for a committed submission."""

    id: UUID
    status: Literal["queued"]


class Failure(BaseModel):
    """Redacted diagnosis for an unsuccessful attempt."""

    stage: str
    reason: str


class Download(BaseModel):
    """Current snapshot returned by the status endpoint."""

    id: UUID
    status: Literal["queued", "running", "completed", "failed"]
    retries: int
    error: str | None
    failures: list[Failure]
    delivery: Literal["single", "merged"] | None
    fps: float | None
    result: FileSummary | None


class Error(BaseModel):
    """Public failure without user input or provider diagnostics."""

    detail: str


class RecentDownload(BaseModel):
    """Safe card data for a dedicated single-owner installation."""

    id: UUID
    title: str | None
    poster: str | None
    format: Literal["MP4"]
    result: FileSummary
    accepted_at: datetime
    platform: str | None
