"""Authoritative PostgreSQL mapping for download jobs."""

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import DateTime
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.db import Base


class Job(Base):
    """The only authoritative state for a download."""

    __tablename__ = "downloads"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    url: Mapped[str]
    status: Mapped[str]
    event_id: Mapped[UUID]
    deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    retries: Mapped[int]
    selection: Mapped[str | None]
    failures: Mapped[list[dict[str, str]] | None] = mapped_column(
        JSONB(none_as_null=True)
    )
    error: Mapped[str | None]
    result: Mapped[dict[str, Any] | None] = mapped_column(
        JSONB(none_as_null=True)
    )
