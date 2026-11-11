"""SQLAlchemy repository for persisted official AI provider configurations."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.db import as_utc
from app.models import AiProviderProfileRow
from app.services.ai_provider_models import (
    AiProviderAuthMode,
    AiProviderEngine,
    AiProviderProfile,
)


class SqlAlchemyAiProviderRepository:
    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def list_profiles(self) -> tuple[AiProviderProfile, ...]:
        async with self._sessions() as session:
            rows = (
                await session.scalars(
                    select(AiProviderProfileRow).order_by(
                        AiProviderProfileRow.is_active.desc(),
                        AiProviderProfileRow.created_at.asc(),
                        AiProviderProfileRow.key.asc(),
                    )
                )
            ).all()
            return tuple(_to_domain(row) for row in rows)

    async def get_profile(self, key: str) -> AiProviderProfile | None:
        async with self._sessions() as session:
            row = await session.get(AiProviderProfileRow, key)
            return _to_domain(row) if row is not None else None

    async def get_active_profile(self) -> AiProviderProfile | None:
        async with self._sessions() as session:
            row = await session.scalar(
                select(AiProviderProfileRow)
                .where(AiProviderProfileRow.is_active.is_(True))
                .limit(1)
            )
            return _to_domain(row) if row is not None else None

    async def upsert_profile(
        self,
        *,
        key: str,
        display_name: str,
        engine: AiProviderEngine,
        auth_mode: AiProviderAuthMode,
        base_url: str,
        model: str,
        credential_ciphertext: bytes,
        credential_key_id: str,
        activate: bool,
        now: datetime,
    ) -> AiProviderProfile:
        async with self._sessions() as session, session.begin():
            if activate:
                await session.execute(
                    update(AiProviderProfileRow)
                    .where(
                        AiProviderProfileRow.is_active.is_(True),
                        AiProviderProfileRow.key != key,
                    )
                    .values(is_active=False, updated_at=now)
                )
            row = await session.get(AiProviderProfileRow, key, with_for_update=True)
            if row is None:
                row = AiProviderProfileRow(
                    key=key,
                    display_name=display_name,
                    engine=engine.value,
                    auth_mode=auth_mode.value,
                    base_url=base_url,
                    model=model,
                    credential_ciphertext=credential_ciphertext,
                    credential_key_id=credential_key_id,
                    is_active=activate,
                    created_at=now,
                    updated_at=now,
                )
                session.add(row)
            else:
                row.display_name = display_name
                row.engine = engine.value
                row.auth_mode = auth_mode.value
                row.base_url = base_url
                row.model = model
                row.credential_ciphertext = credential_ciphertext
                row.credential_key_id = credential_key_id
                if activate:
                    row.is_active = True
                row.updated_at = now
            await session.flush()
            return _to_domain(row)

    async def activate_profile(
        self, key: str, *, now: datetime
    ) -> AiProviderProfile | None:
        async with self._sessions() as session, session.begin():
            row = await session.get(AiProviderProfileRow, key, with_for_update=True)
            if row is None:
                return None
            await session.execute(
                update(AiProviderProfileRow)
                .where(
                    AiProviderProfileRow.is_active.is_(True),
                    AiProviderProfileRow.key != key,
                )
                .values(is_active=False, updated_at=now)
            )
            row.is_active = True
            row.updated_at = now
            await session.flush()
            return _to_domain(row)

    async def delete_profile(self, key: str) -> bool:
        async with self._sessions() as session, session.begin():
            row = await session.get(AiProviderProfileRow, key)
            if row is None:
                return False
            await session.delete(row)
            return True


def _to_domain(row: AiProviderProfileRow) -> AiProviderProfile:
    return AiProviderProfile(
        key=row.key,
        display_name=row.display_name,
        engine=AiProviderEngine(row.engine),
        auth_mode=AiProviderAuthMode(row.auth_mode),
        base_url=row.base_url,
        model=row.model,
        credential_ciphertext=row.credential_ciphertext,
        credential_key_id=row.credential_key_id,
        is_active=row.is_active,
        created_at=as_utc(row.created_at),
        updated_at=as_utc(row.updated_at),
    )
