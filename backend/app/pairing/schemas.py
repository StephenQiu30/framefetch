"""Strict loopback request and response payloads for browser pairing."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.media.social import PEERTUBE_ID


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
