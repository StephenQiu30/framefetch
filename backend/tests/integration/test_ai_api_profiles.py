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
async def test_api_engine_constraints_enforce_official_routes_and_roles(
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
        is_fallback=bindparam("is_fallback"),
    )
    async with postgres_engine.begin() as connection:
        for key, engine, url, active, fallback in (
            (
                "ark-payg",
                "volcengine",
                "https://ark.cn-beijing.volces.com/api/v3",
                True,
                False,
            ),
            (
                "ark-coding",
                "volcengine",
                "https://ark.cn-beijing.volces.com/api/coding/v3",
                False,
                False,
            ),
            (
                "ark-plan",
                "volcengine",
                "https://ark.cn-beijing.volces.com/api/plan/v3",
                False,
                True,
            ),
            ("ds-main", "deepseek", "https://api.deepseek.com", False, False),
            ("oai-main", "openai", "https://api.openai.com/v1", False, False),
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
                    is_fallback=fallback,
                ),
            )

    invalid_cases = (
        dict(
            key="legacy-codex",
            engine="codex",
            auth="api_key",
            url="https://api.openai.com/v1",
            secret=b"controlled-ciphertext",
            key_id="test",
            is_active=False,
            is_fallback=False,
        ),
        dict(
            key="legacy-openrouter",
            engine="openrouter",
            auth="api_key",
            url="https://openrouter.ai/api/v1",
            secret=b"controlled-ciphertext",
            key_id="test",
            is_active=False,
            is_fallback=False,
        ),
        dict(
            key="invalid-host-login",
            engine="openai",
            auth="host_login",
            url=None,
            secret=None,
            key_id=None,
            is_active=False,
            is_fallback=False,
        ),
        dict(
            key="wrong-ark-endpoint",
            engine="volcengine",
            auth="api_key",
            url="https://ark.cn-beijing.volces.com/api/v3/v1",
            secret=b"controlled-ciphertext",
            key_id="test",
            is_active=False,
            is_fallback=False,
        ),
        dict(
            key="wrong-openai-endpoint",
            engine="openai",
            auth="api_key",
            url="https://other.example/v1",
            secret=b"controlled-ciphertext",
            key_id="test",
            is_active=False,
            is_fallback=False,
        ),
        dict(
            key="active-and-fallback",
            engine="openai",
            auth="api_key",
            url="https://api.openai.com/v1",
            secret=b"controlled-ciphertext",
            key_id="test",
            is_active=True,
            is_fallback=True,
        ),
        dict(
            key="second-active",
            engine="openai",
            auth="api_key",
            url="https://api.openai.com/v1",
            secret=b"controlled-ciphertext",
            key_id="test",
            is_active=True,
            is_fallback=False,
        ),
        dict(
            key="second-fallback",
            engine="deepseek",
            auth="api_key",
            url="https://api.deepseek.com",
            secret=b"controlled-ciphertext",
            key_id="test",
            is_active=False,
            is_fallback=True,
        ),
    )
    for params in invalid_cases:
        with pytest.raises(IntegrityError):
            async with postgres_engine.begin() as connection:
                await connection.execute(statement, params)


@pytest.mark.asyncio
async def test_repository_fallback_transactions_preserve_single_active_and_fallback(
    postgres_engine: AsyncEngine,
) -> None:
    sessions = async_sessionmaker(postgres_engine, expire_on_commit=False)
    repository = SqlAlchemyAiProviderRepository(sessions)
    now = datetime(2026, 9, 1, tzinfo=UTC)

    await repository.create_profile(
        key="first",
        display_name="First",
        engine=AiProviderEngine.OPENAI,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
        credential_ciphertext=b"cipher-1",
        credential_key_id="k1",
        now=now,
    )
    await repository.create_profile(
        key="second",
        display_name="Second",
        engine=AiProviderEngine.DEEPSEEK,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://api.deepseek.com",
        model="deepseek-chat",
        credential_ciphertext=b"cipher-2",
        credential_key_id="k1",
        now=now,
    )
    await repository.create_profile(
        key="third",
        display_name="Third",
        engine=AiProviderEngine.VOLCENGINE,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://ark.cn-beijing.volces.com/api/v3",
        model="doubao-seed-2-0-lite",
        credential_ciphertext=b"cipher-3",
        credential_key_id="k1",
        now=now,
    )

    active = await repository.activate_profile("first", now=now)
    assert (
        active is not None and active.is_active is True and active.is_fallback is False
    )

    fb2 = await repository.set_fallback_profile("second", now=now)
    assert fb2 is not None and fb2.is_fallback is True and fb2.is_active is False

    fb3 = await repository.set_fallback_profile("third", now=now)
    assert fb3 is not None and fb3.is_fallback is True
    assert (await repository.get_profile("second")) is not None
    assert not (await repository.get_profile("second")).is_fallback  # type: ignore[union-attr]

    promoted = await repository.activate_profile("third", now=now)
    assert (
        promoted is not None
        and promoted.is_active is True
        and promoted.is_fallback is False
    )
    assert await repository.get_fallback_profile() is None

    fb1 = await repository.set_fallback_profile("first", now=now)
    assert fb1 is not None and fb1.is_fallback is True
    cleared = await repository.clear_fallback_profile("first", now=now)
    assert cleared is not None and cleared.is_fallback is False
    assert await repository.get_fallback_profile() is None
