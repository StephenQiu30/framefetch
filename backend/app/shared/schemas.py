"""Shared allowlisted verification summary across media delivery domains."""

from pydantic import BaseModel


class FileSummary(BaseModel):
    """Public verification fields from a completed media object."""

    size: int
    duration: float
    width: int
    height: int
    sha256: str
