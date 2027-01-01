"""Transactional outbox table mapping shared across domain writers."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, FetchedValue, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.db import Base


class Event(Base):
    """Delivery receipt independent of business completion."""

    __tablename__ = "outbox"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    job_id: Mapped[UUID | None] = mapped_column(ForeignKey("downloads.id"))
    import_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("video_imports.id")
    )
    available: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=FetchedValue()
    )
    published: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    @property
    def target(self) -> str:
        """Identify the owning domain without probing unrelated tables."""
        return "download" if self.job_id is not None else "import"

    @property
    def resource_id(self) -> UUID:
        """Return the owning download or import identifier."""
        target_id = self.job_id or self.import_id
        if target_id is None:
            raise ValueError("Outbox event has no target identifier")
        return target_id
