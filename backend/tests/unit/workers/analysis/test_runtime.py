from __future__ import annotations

import os
import sys
import threading
from datetime import UTC, datetime
from pathlib import Path

import pytest
from app.core.config import Settings
from app.integrations.ai_api.analyzer import ApiAnalyzer
from app.integrations.process import tool_environment
from app.services.ai_providers import (
    AiProviderAuthMode,
    AiProviderEngine,
    AiProviderProfile,
)
from app.workers.analysis import profile_runtime, providers
from app.workers.analysis.providers import (
    ConfiguredAnalyzerResolver,
)


def _profile(
    *,
    key: str = "deepseek",
    engine: AiProviderEngine = AiProviderEngine.DEEPSEEK,
    base_url: str = "https://api.deepseek.com",
    model: str = "deepseek-chat",
    is_active: bool = True,
    ciphertext: bytes = b"ciphertext",
    updated_at: datetime | None = None,
) -> AiProviderProfile:
    now = updated_at or datetime(2026, 9, 17, tzinfo=UTC)
    return AiProviderProfile(
        key=key,
        display_name=key,
        engine=engine,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url=base_url,
        model=model,
        credential_ciphertext=ciphertext,
        credential_key_id="fernet-test",
        is_active=is_active,
        created_at=now,
        updated_at=now,
    )


class _Cipher:
    def decrypt(self, provider_key: str, ciphertext: bytes, key_id: str) -> str:
        assert provider_key and key_id == "fernet-test"
        return ciphertext.decode()


def test_worker_discards_api_key_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "must-not-be-used")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "must-not-be-used")
    monkeypatch.setenv("ARK_API_KEY", "must-not-be-used")
    monkeypatch.setenv("ANTHROPIC_AUTH_TOKEN", "must-not-be-used")

    environment = tool_environment(Path.cwd())

    for forbidden in (
        "OPENAI_API_KEY",
        "DEEPSEEK_API_KEY",
        "ARK_API_KEY",
        "ANTHROPIC_AUTH_TOKEN",
    ):
        assert forbidden not in environment
    assert "HOME" in environment
    if sys.platform == "win32":
        assert environment["SYSTEMROOT"] == os.environ["SYSTEMROOT"]


@pytest.mark.parametrize(
    ("engine", "base_url", "model", "expected_vision"),
    [
        (AiProviderEngine.DEEPSEEK, "https://api.deepseek.com", "deepseek-chat", False),
        (
            AiProviderEngine.VOLCENGINE,
            "https://ark.cn-beijing.volces.com/api/v3",
            "doubao-seed-1-6-vision-250815",
            True,
        ),
        (
            AiProviderEngine.VOLCENGINE,
            "https://ark.cn-beijing.volces.com/api/coding/v3",
            "ark-code-latest",
            False,
        ),
        (AiProviderEngine.OPENAI, "https://api.openai.com/v1", "gpt-4o", True),
    ],
)
@pytest.mark.asyncio
async def test_official_profiles_build_api_analyzer_and_vision_capability(
    engine: AiProviderEngine,
    base_url: str,
    model: str,
    expected_vision: bool,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    profile = _profile(key=engine.value, engine=engine, base_url=base_url, model=model)

    class Repository:
        async def get_active_profile(self) -> AiProviderProfile:
            return profile

    monkeypatch.setattr(
        providers,
        "media_preflight",
        lambda **kwargs: (Path(sys.executable), Path(sys.executable)),
    )
    resolver = ConfiguredAnalyzerResolver(
        Settings(app_env="test", analysis_enabled=True, _env_file=None),
        Repository(),  # type: ignore[arg-type]
        _Cipher(),  # type: ignore[arg-type]
    )

    selection = await resolver.resolve()

    assert isinstance(selection.analyzer, ApiAnalyzer)
    assert selection.provider == profile.key
    assert selection.model == model
    assert selection.supports_vision is expected_vision
    assert f"official-{engine.value}/" in selection.cli_version
    assert len(selection.binding_sha256) == 64


@pytest.mark.asyncio
async def test_updated_active_profile_rebuilds_runtime(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class Repository:
        def __init__(self) -> None:
            self.active = _profile(
                key="openai",
                engine=AiProviderEngine.OPENAI,
                base_url="https://api.openai.com/v1",
                model="gpt-4o",
                ciphertext=b"secret-a",
                updated_at=datetime(2026, 9, 17, tzinfo=UTC),
            )

        async def get_active_profile(self) -> AiProviderProfile:
            return self.active

    repo = Repository()
    checks = []

    def probe(**kwargs):
        checks.append(threading.get_ident())
        return Path(sys.executable), Path(sys.executable)

    monkeypatch.setattr(providers, "media_preflight", probe)
    resolver = ConfiguredAnalyzerResolver(
        Settings(app_env="test", analysis_enabled=True, _env_file=None),
        repo,  # type: ignore[arg-type]
        _Cipher(),  # type: ignore[arg-type]
    )

    first = await resolver.resolve()
    cached = await resolver.resolve()
    assert first.binding_sha256 == cached.binding_sha256
    assert first.analyzer is not cached.analyzer

    repo.active = _profile(
        key="deepseek",
        engine=AiProviderEngine.DEEPSEEK,
        base_url="https://api.deepseek.com",
        model="deepseek-chat",
        updated_at=datetime(2026, 9, 18, tzinfo=UTC),
    )
    second = await resolver.resolve()
    assert len(checks) == 1
    assert checks[0] != threading.get_ident()
    assert second.binding_sha256 != first.binding_sha256
    assert second.provider == "deepseek"
    assert second.supports_vision is False


def test_runtime_registry_covers_every_declared_engine() -> None:
    assert set(profile_runtime._RUNTIME_FACTORIES) == set(AiProviderEngine)
