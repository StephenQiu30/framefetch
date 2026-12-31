"""Allowlisted public HTTP payloads. Never expose storage or source details."""

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.media.sources import check_url


class Link(BaseModel):
    """Only a public link is accepted."""

    model_config = ConfigDict(extra="forbid")
    url: str = Field(max_length=4096)

    @field_validator("url")
    @classmethod
    def validate_url(cls, value: str) -> str:
        check_url(value)
        return value


class Accepted(BaseModel):
    """Receipt for a committed submission."""

    id: UUID
    status: Literal["queued"]


class Failure(BaseModel):
    """Redacted diagnosis for an unsuccessful attempt."""

    stage: str
    reason: str


class FileSummary(BaseModel):
    """Public verification fields from a completed download."""

    size: int
    duration: float
    width: int
    height: int
    sha256: str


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
