"""Database ORM model for official AI provider configurations."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Index,
    LargeBinary,
    String,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, utc_now


class AiProviderProfileRow(Base):
    __tablename__ = "ai_provider_profiles"
    __table_args__ = (
        CheckConstraint(
            "engine IN ('volcengine', 'deepseek', 'openai')",
            name="ck_ai_provider_engine",
        ),
        CheckConstraint(
            "key IN ('volcengine', 'deepseek', 'openai') AND key = engine",
            name="ck_ai_provider_canonical_key",
        ),
        CheckConstraint(
            "auth_mode = 'api_key'",
            name="ck_ai_provider_auth_mode",
        ),
        CheckConstraint(
            "base_url IS NOT NULL "
            "AND credential_ciphertext IS NOT NULL "
            "AND credential_key_id IS NOT NULL",
            name="ck_ai_provider_auth_shape",
        ),
        CheckConstraint(
            "(engine <> 'openai' OR base_url = 'https://api.openai.com/v1') "
            "AND (engine <> 'deepseek' OR base_url = 'https://api.deepseek.com') "
            "AND (engine <> 'volcengine' OR "
            "base_url ~ '^https://ark\\.[a-z0-9-]+\\.volces\\.com/api(/(coding|plan))?/v3$')",
            name="ck_ai_provider_official_endpoint",
        ),
        Index(
            "uq_ai_provider_active",
            "is_active",
            unique=True,
            postgresql_where=text("is_active"),
        ),
    )

    key: Mapped[str] = mapped_column(String(32), primary_key=True)
    display_name: Mapped[str] = mapped_column(String(64), nullable=False)
    engine: Mapped[str] = mapped_column(String(32), nullable=False)
    auth_mode: Mapped[str] = mapped_column(String(32), nullable=False)
    base_url: Mapped[str | None] = mapped_column(String(2048), nullable=True)
    model: Mapped[str] = mapped_column(String(128), nullable=False)
    credential_ciphertext: Mapped[bytes | None] = mapped_column(
        LargeBinary, nullable=True
    )
    credential_key_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
