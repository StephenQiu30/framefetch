"""Authoritative PostgreSQL mapping for resumable private video imports."""

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import BigInteger, DateTime
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.db import Base


class VideoImport(Base):
    """A single owner's resumable upload, independent of download jobs."""

    __tablename__ = "video_imports"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    owner: Mapped[bytes]
    fingerprint: Mapped[bytes | None]
    size: Mapped[int] = mapped_column(BigInteger)
    parts: Mapped[list[str]] = mapped_column(JSONB)
    received: Mapped[int]
    confirmed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str]
    event_id: Mapped[UUID | None]
    deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error: Mapped[str | None]
    result: Mapped[dict[str, Any] | None] = mapped_column(
        JSONB(none_as_null=True)
    )
    cleanup: Mapped[bool]
