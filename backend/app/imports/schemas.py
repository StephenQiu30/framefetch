"""Private request and receipt payloads for local file imports."""

from typing import Annotated, Literal
from uuid import UUID

from pydantic import UUID4, BaseModel, ConfigDict, Field, StrictBool

from app.shared.schemas import FileSummary


class ImportRequest(BaseModel):
    """An explicit rights confirmation and a fixed ordered chunk manifest."""

    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    id: UUID4
    size: int = Field(gt=0, strict=True)
    confirmed: StrictBool
    parts: list[Annotated[str, Field(pattern="^[0-9a-f]{64}$")]] = Field(
        min_length=1, max_length=2048
    )


class ImportReceipt(BaseModel):
    """Owner-only progress. No paths, original filenames or access keys."""

    id: UUID
    status: Literal["uploading", "queued", "checking", "ready", "failed"]
    size: int
    received: int
    error: str | None
    result: FileSummary | None
    audio: bool | None
    fps: float | None


class ImportInventory(BaseModel):
    part_bytes: int
    max_bytes: int
    available_bytes: int
    items: list[ImportReceipt]
