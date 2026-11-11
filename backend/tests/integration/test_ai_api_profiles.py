from __future__ import annotations

from datetime import UTC, datetime

import pytest
from app.core.db import async_sessionmaker
from app.models.ai_provider import AiProviderProfileRow
from app.repositories.ai_provider_repository import SqlAlchemyAiProviderRepository
from app.services.ai_provider_models import AiProviderAuthMode, AiProviderEngine
from sqlalchemy import bindparam, insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine


@pytest.mark.asyncio
async def test_api_engine_constraints_enforce_official_canonical_services(
    postgres_engine: AsyncEngine,
) -> None:
    statement = insert(AiProviderProfileRow).values(
        key=bindparam("key"),
        display_name="API",
        engine=bindparam("engine"),
        auth_mode=bindparam("auth"),
        base_url=bindparam("url"),
        model="official-model",
        credential_ciphertext=bindparam("secret"),
        credential_key_id=bindparam("key_id"),
        is_active=bindparam("is_active"),
    )
    async with postgres_engine.begin() as connection:
        for key, engine, url, active in (
            (
                "volcengine",
                "volcengine",
                "https://ark.cn-beijing.volces.com/api/v3",
                True,
            ),
            ("deepseek", "deepseek", "https://api.deepseek.com", False),
            ("openai", "openai", "https://api.openai.com/v1", False),
        ):
            await connection.execute(
                statement,
                dict(
                    key=key,
                    engine=engine,
                    auth="api_key",
                    url=url,
                    secret=b"controlled-ciphertext",
                    key_id="test",
                    is_active=active,
                ),
            )

    invalid_cases = (
        dict(
            key="custom-slug",
            engine="openai",
            auth="api_key",
            url="https://api.openai.com/v1",
            secret=b"controlled-ciphertext",
            key_id="test",
            is_active=False,
        ),
        dict(
            key="openai",
            engine="deepseek",
            auth="api_key",
            url="https://api.deepseek.com",
            secret=b"controlled-ciphertext",
            key_id="test",
            is_active=False,
        ),
        dict(
            key="legacy-openrouter",
            engine="openrouter",
            auth="api_key",
            url="https://openrouter.ai/api/v1",
            secret=b"controlled-ciphertext",
            key_id="test",
            is_active=False,
        ),
        dict(
            key="openai",
            engine="openai",
            auth="host_login",
            url=None,
            secret=None,
            key_id=None,
            is_active=False,
        ),
        dict(
            key="volcengine",
            engine="volcengine",
            auth="api_key",
            url="https://ark.cn-beijing.volces.com/api/v3/v1",
            secret=b"controlled-ciphertext",
            key_id="test",
            is_active=False,
        ),
        dict(
            key="openai",
            engine="openai",
            auth="api_key",
            url="https://other.example/v1",
            secret=b"controlled-ciphertext",
            key_id="test",
            is_active=False,
        ),
    )
    for params in invalid_cases:
        with pytest.raises(IntegrityError):
            async with postgres_engine.begin() as connection:
                await connection.execute(statement, params)


@pytest.mark.asyncio
async def test_repository_upsert_and_activate_preserve_single_active(
    postgres_engine: AsyncEngine,
) -> None:
    sessions = async_sessionmaker(postgres_engine, expire_on_commit=False)
    repository = SqlAlchemyAiProviderRepository(sessions)
    now = datetime(2026, 9, 1, tzinfo=UTC)

    first = await repository.upsert_profile(
        key="openai",
        display_name="OpenAI",
        engine=AiProviderEngine.OPENAI,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
        credential_ciphertext=b"cipher-1",
        credential_key_id="k1",
        activate=True,
        now=now,
    )
    assert first.is_active is True

    second = await repository.upsert_profile(
        key="deepseek",
        display_name="DeepSeek",
        engine=AiProviderEngine.DEEPSEEK,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://api.deepseek.com",
        model="deepseek-chat",
        credential_ciphertext=b"cipher-2",
        credential_key_id="k1",
        activate=False,
        now=now,
    )
    assert second.is_active is False

    third = await repository.upsert_profile(
        key="volcengine",
        display_name="火山引擎方舟",
        engine=AiProviderEngine.VOLCENGINE,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://ark.cn-beijing.volces.com/api/v3",
        model="doubao-seed-2-0-lite",
        credential_ciphertext=b"cipher-3",
        credential_key_id="k1",
        activate=True,
        now=now,
    )
    assert third.is_active is True
    assert not (await repository.get_profile("openai")).is_active  # type: ignore[union-attr]

    promoted = await repository.activate_profile("deepseek", now=now)
    assert promoted is not None and promoted.is_active is True
    assert not (await repository.get_profile("volcengine")).is_active  # type: ignore[union-attr]
    assert await repository.delete_profile("deepseek") is True
    assert await repository.get_active_profile() is None
