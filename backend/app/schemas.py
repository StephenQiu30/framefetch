"""Allowlisted public HTTP payloads. Never expose storage or source details."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.media.social import PEERTUBE_ID
from app.media.sources import submission_url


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


class PairReference(BaseModel):
    """The local target is always determined by the server, never the body."""

    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    pair_id: UUID


class PairProbe(PairReference):
    nonce: str = Field(pattern="^[0-9a-f]{64}$")


class WorkRequest(PairReference):
    platform: Literal["framatube"]
    action: Literal["save_public"]
    work: str = Field(pattern=PEERTUBE_ID)


class WorkConfirmation(WorkRequest):
    request_id: UUID


class CancelRequest(PairReference):
    request_id: UUID


class PairReceipt(BaseModel):
    id: UUID
    work: str


class Connection(BaseModel):
    expires_at: datetime
    latest: PairReceipt | None


class NewConnection(BaseModel):
    token: str = Field(repr=False)
    expires_at: datetime


class PendingAction(BaseModel):
    request_id: UUID
    expires_at: datetime
    work: str
