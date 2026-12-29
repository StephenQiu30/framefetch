from datetime import UTC, datetime
from uuid import uuid4

import pytest
from app.core.config import Settings
from app.core.db import create_session_factory
from app.core.security.ai_provider_cipher import (
    FernetAiProviderSecretCipher,
    provider_cipher,
)
from app.core.security.url_cipher import URLCipher
from app.models.ai_provider import AiProviderProfileRow
from app.repositories.analysis.repository import SqlAlchemyAnalysisRepository
from app.services.quotas import UserQuota
from app.workers.rekey_ai_providers import rekey_profiles
from cryptography.fernet import Fernet
from sqlalchemy import select, text
from tests.integration.test_original_skill_execution import (
    OWNER,
    Storage,
    creator,
    seed_document,
)


async def seed_channels(engine):
    source = Fernet.generate_key()
    settings = Settings(
        _env_file=None,
        app_env="test",
        url_encryption_key=source.decode(),
        ai_provider_encryption_key=Fernet.generate_key().decode(),
    )
    old = FernetAiProviderSecretCipher(
        URLCipher(source), key_id=settings.url_encryption_key_id
    )
    secrets = {name: uuid4().hex for name in ("deepseek", "openai")}
    async with create_session_factory(engine).begin() as session:
        for name, endpoint in (
            ("deepseek", "https://api.deepseek.com"),
            ("openai", "https://api.openai.com/v1"),
        ):
            session.add(
                AiProviderProfileRow(
                    key=name,
                    display_name=name,
                    engine=name,
                    auth_mode="api_key",
                    base_url=endpoint,
                    model="text-model",
                    is_active=name == "openai",
                    credential_ciphertext=old.encrypt(name, secrets[name]),
                    credential_key_id=old.key_id,
                    updated_at=datetime.now(UTC),
                )
            )
    return settings, secrets


async def channel_rows(engine):
    async with create_session_factory(engine)() as session:
        rows = await session.scalars(select(AiProviderProfileRow))
        return {
            row.key: (
                row.credential_ciphertext,
                row.credential_key_id,
                row.is_active,
                row.updated_at,
            )
            for row in rows
        }


async def test_preflight_is_read_only_and_apply_only_rekeys_once(postgres_engine):
    settings, secrets = await seed_channels(postgres_engine)
    before = await channel_rows(postgres_engine)
    assert await rekey_profiles(postgres_engine, settings) == 2
    assert await channel_rows(postgres_engine) == before
    assert await rekey_profiles(postgres_engine, settings, apply=True) == 2
    migrated = await channel_rows(postgres_engine)
    cipher = provider_cipher(settings.ai_provider_encryption_key)
    for key, (encrypted, key_id, active, updated) in migrated.items():
        assert encrypted != before[key][0]
        assert (active, updated) == before[key][2:]
        assert key_id == cipher.key_id
        assert cipher.decrypt(key, encrypted, key_id) == secrets[key]
    assert await rekey_profiles(postgres_engine, settings, apply=True) == 0
    assert await channel_rows(postgres_engine) == migrated
    wrong = Settings(
        _env_file=None,
        app_env="test",
        ai_provider_encryption_key=Fernet.generate_key().decode(),
    )
    with pytest.raises(ValueError):
        await rekey_profiles(postgres_engine, wrong)
    assert await channel_rows(postgres_engine) == migrated


@pytest.mark.parametrize("field", ["credential_key_id", "credential_ciphertext"])
async def test_invalid_channel_leaves_all_profiles_unchanged(postgres_engine, field):
    settings, secrets = await seed_channels(postgres_engine)
    async with create_session_factory(postgres_engine).begin() as session:
        row = await session.get(AiProviderProfileRow, "openai")
        setattr(row, field, "unknown" if field == "credential_key_id" else b"broken")
    before = await channel_rows(postgres_engine)
    with pytest.raises(ValueError) as error:
        await rekey_profiles(postgres_engine, settings, apply=True)
    assert all(value not in str(error.value) for value in secrets.values())
    assert await channel_rows(postgres_engine) == before


async def test_inflight_run_prevents_rekey(postgres_engine):
    settings, _ = await seed_channels(postgres_engine)
    sessions = create_session_factory(postgres_engine)
    repository = SqlAlchemyAnalysisRepository(sessions)
    identifier, _ = await seed_document(sessions, Storage())
    await creator(repository)(
        identifier,
        OWNER,
        "rekey",
        "article-format",
        "zh-CN",
        quota=UserQuota(exempt=True),
    )
    before = await channel_rows(postgres_engine)
    for apply in (False, True):
        with pytest.raises(ValueError, match="in flight"):
            await rekey_profiles(postgres_engine, settings, apply=apply)
    assert await channel_rows(postgres_engine) == before


async def test_rekey_cannot_race_channel_configuration(postgres_engine):
    from sqlalchemy.exc import DBAPIError

    settings, _ = await seed_channels(postgres_engine)
    before = await channel_rows(postgres_engine)
    async with postgres_engine.begin() as busy:
        await busy.execute(
            text("LOCK TABLE ai_provider_profiles IN ROW EXCLUSIVE MODE")
        )
        with pytest.raises(DBAPIError) as error:
            await rekey_profiles(postgres_engine, settings, apply=True)
        assert error.value.orig.sqlstate == "55P03"
    assert await channel_rows(postgres_engine) == before
