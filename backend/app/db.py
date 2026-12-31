"""PostgreSQL connections and durable records."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    create_engine,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

from app.config import settings

engine = create_engine(
    f"postgresql+psycopg://framefetch:{settings.postgres_password}@{settings.db_host}/framefetch",
    pool_pre_ping=True,
    hide_parameters=True,
    connect_args={"connect_timeout": 5},
)
Session = sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    """Shared database metadata."""


class Job(Base):
    """The only authoritative state for a download."""

    __tablename__ = "downloads"
    __table_args__ = (
        CheckConstraint("status IN ('queued','running','completed','failed')"),
        CheckConstraint("(status='running') = (deadline IS NOT NULL)"),
        CheckConstraint("(status='completed') = (result IS NOT NULL)"),
    )
    id: Mapped[UUID] = mapped_column(primary_key=True)
    url: Mapped[str]
    status: Mapped[str]
    event_id: Mapped[UUID]
    deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    retries: Mapped[int] = mapped_column(default=0)
    selection: Mapped[str | None]
    failures: Mapped[list | None] = mapped_column(JSONB(none_as_null=True))
    error: Mapped[str | None]
    result: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))


class Event(Base):
    """Delivery receipt independent of business completion."""

    __tablename__ = "outbox"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    job_id: Mapped[UUID] = mapped_column(ForeignKey("downloads.id"))
    available: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    published: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
