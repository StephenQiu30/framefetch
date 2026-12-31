"""Read/write mappings only. The database owns defaults and constraints."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    DateTime,
    FetchedValue,
    ForeignKey,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    """Shared database metadata."""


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
    failures: Mapped[list | None] = mapped_column(JSONB(none_as_null=True))
    error: Mapped[str | None]
    result: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))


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
    result: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    cleanup: Mapped[bool]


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
