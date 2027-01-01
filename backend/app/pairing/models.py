"""Authoritative PostgreSQL mappings for local browser pairing."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.db import Base


class BrowserPair(Base):
    """An invitation or its exchanged, non-renewable connection."""

    __tablename__ = "browser_pairs"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    port: Mapped[int]
    digest: Mapped[bytes]
    attempts: Mapped[int]
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    connected_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True)
    )
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class BrowserAction(Base):
    """A pending request or an immutable association with one job."""

    __tablename__ = "browser_actions"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    pair_id: Mapped[UUID] = mapped_column(ForeignKey("browser_pairs.id"))
    work: Mapped[str]
    boot_id: Mapped[UUID]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    job_id: Mapped[UUID | None] = mapped_column(ForeignKey("downloads.id"))
