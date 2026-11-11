from __future__ import annotations

import asyncio
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

import pytest
from app.core.config import Settings
from app.integrations.ai_api.analyzer import ApiAnalyzer
from app.integrations.ai_api.errors import AnalysisCliError
from app.services.ai_providers import (
    AiProviderAuthMode,
    AiProviderEngine,
    AiProviderProfile,
)
from app.workers.analysis import profile_runtime
from app.workers.analysis.providers import (
    ConfiguredAnalyzerResolver,
    authentication_environment,
)


def _profile(
    *,
    key: str = "deepseek-main",
    engine: AiProviderEngine = AiProviderEngine.DEEPSEEK,
    base_url: str = "https://api.deepseek.com",
    model: str = "deepseek-chat",
    is_active: bool = True,
    is_fallback: bool = False,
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
        is_fallback=is_fallback,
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

    environment = authentication_environment()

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
    profile = _profile(engine=engine, base_url=base_url, model=model)

    class Repository:
        async def get_active_profile(self) -> AiProviderProfile:
            return profile

        async def get_fallback_profile(self) -> AiProviderProfile | None:
            return None

    monkeypatch.setattr(
        profile_runtime,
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
async def test_updated_active_or_fallback_profile_rebuilds_runtime(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class Repository:
        def __init__(self) -> None:
            self.active = _profile(model="gpt-4o", ciphertext=b"secret-a")
            self.fallback: AiProviderProfile | None = None

        async def get_active_profile(self) -> AiProviderProfile:
            return self.active

        async def get_fallback_profile(self) -> AiProviderProfile | None:
            return self.fallback

    repo = Repository()
    repo.active = _profile(
        engine=AiProviderEngine.OPENAI,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
        ciphertext=b"secret-a",
        updated_at=datetime(2026, 9, 17, tzinfo=UTC),
    )
    monkeypatch.setattr(
        profile_runtime,
        "media_preflight",
        lambda **kwargs: (Path(sys.executable), Path(sys.executable)),
    )
    resolver = ConfiguredAnalyzerResolver(
        Settings(app_env="test", analysis_enabled=True, _env_file=None),
        repo,  # type: ignore[arg-type]
        _Cipher(),  # type: ignore[arg-type]
    )

    first = await resolver.resolve()
    cached = await resolver.resolve()
    assert first.binding_sha256 == cached.binding_sha256

    repo.fallback = _profile(
        key="volcengine-backup",
        engine=AiProviderEngine.VOLCENGINE,
        base_url="https://ark.cn-beijing.volces.com/api/v3",
        model="doubao-seed-1-6-vision-250815",
        is_active=False,
        is_fallback=True,
        updated_at=datetime(2026, 9, 18, tzinfo=UTC),
    )
    second = await resolver.resolve()
    assert second.binding_sha256 != first.binding_sha256
    assert second.fallback_route is not None
    assert second.fallback_route.provider == "volcengine-backup"


def test_runtime_registry_covers_every_declared_engine() -> None:
    assert set(profile_runtime._RUNTIME_FACTORIES) == set(AiProviderEngine)


class _StubRouteAnalyzer:
    supports_skill_images = True

    def __init__(
        self,
        outcomes: list[object],
        *,
        provider_label: str,
    ) -> None:
        self._outcomes = list(outcomes)
        self._provider_label = provider_label
        self.calls: int = 0

    async def analyze(
        self,
        request: object,
        *,
        cancel_event: asyncio.Event | None = None,
    ) -> object:
        del request, cancel_event
        self.calls += 1
        outcome = self._outcomes.pop(0)
        if isinstance(outcome, BaseException):
            raise outcome
        return outcome

    async def analyze_screenplay(
        self,
        request: object,
        *,
        cancel_event: asyncio.Event | None = None,
    ) -> object:
        return await self.analyze(request, cancel_event=cancel_event)

    async def synthesize_screenplay_analysis(
        self,
        request: object,
        *,
        cancel_event: asyncio.Event | None = None,
    ) -> object:
        return await self.analyze(request, cancel_event=cancel_event)


@pytest.mark.parametrize(
    "error",
    [
        AnalysisCliError("analysis_provider_rate_limited", no_model_execution=True),
        AnalysisCliError("analysis_cli_failed", no_model_execution=True),
    ],
)
@pytest.mark.asyncio
async def test_failover_switches_once_on_429_or_5xx_and_stays_latched(
    error: AnalysisCliError,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    primary_profile = _profile(
        key="openai-main",
        engine=AiProviderEngine.OPENAI,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
    )
    fallback_profile = _profile(
        key="volc-backup",
        engine=AiProviderEngine.VOLCENGINE,
        base_url="https://ark.cn-beijing.volces.com/api/v3",
        model="doubao-seed-1-6-vision-250815",
        is_active=False,
        is_fallback=True,
    )
    primary_stub = _StubRouteAnalyzer([error], provider_label="openai-main")
    fallback_stub = _StubRouteAnalyzer(
        [{"step": 1}, {"step": 2}], provider_label="volc-backup"
    )

    class Repository:
        async def get_active_profile(self) -> AiProviderProfile:
            return primary_profile

        async def get_fallback_profile(self) -> AiProviderProfile | None:
            return fallback_profile

    monkeypatch.setattr(
        profile_runtime,
        "media_preflight",
        lambda **kwargs: (Path(sys.executable), Path(sys.executable)),
    )

    resolver = ConfiguredAnalyzerResolver(
        Settings(app_env="test", analysis_enabled=True, _env_file=None),
        Repository(),  # type: ignore[arg-type]
        _Cipher(),  # type: ignore[arg-type]
    )

    # Swap underlying analyzers in built runtimes cleanly via build_profile_runtime
    def fake_build(settings, profile, cipher, *, environment):
        del settings, cipher, environment
        stub = primary_stub if profile.key == "openai-main" else fallback_stub
        return profile_runtime.AnalyzerRuntime(
            analyzer=stub,  # type: ignore[arg-type]
            provider=profile.key,
            model=profile.model,
            cli_version="official-test/1.0",
            supports_vision=True,
        )

    monkeypatch.setattr(
        "app.workers.analysis.providers.build_profile_runtime", fake_build
    )

    selection = await resolver.resolve()
    assert selection.executed_route().provider == "openai-main"

    first_res = await selection.analyzer.analyze(object())  # type: ignore[arg-type]
    second_res = await selection.analyzer.analyze(object())  # type: ignore[arg-type]

    assert first_res == {"step": 1}
    assert second_res == {"step": 2}
    assert primary_stub.calls == 1
    assert fallback_stub.calls == 2
    assert selection.executed_route().provider == "volc-backup"
    assert selection.executed_route().model == "doubao-seed-1-6-vision-250815"

    # Next job resolution starts cleanly on primary again (never poisoned)
    primary_stub._outcomes.append({"next": True})
    next_job_selection = await resolver.resolve()
    assert next_job_selection.executed_route().provider == "openai-main"
    assert await next_job_selection.analyzer.analyze(object()) == {"next": True}  # type: ignore[arg-type]


@pytest.mark.parametrize(
    "error",
    [
        AnalysisCliError("analysis_cli_not_authenticated", no_model_execution=True),
        AnalysisCliError("analysis_cli_timeout", no_model_execution=False),
        AnalysisCliError("invalid_model_output", outcome_known=True),
    ],
)
@pytest.mark.asyncio
async def test_failover_does_not_switch_on_auth_timeout_or_invalid_output(
    error: AnalysisCliError,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    primary_profile = _profile(
        key="openai-main",
        engine=AiProviderEngine.OPENAI,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
    )
    fallback_profile = _profile(
        key="volc-backup",
        engine=AiProviderEngine.VOLCENGINE,
        base_url="https://ark.cn-beijing.volces.com/api/v3",
        model="doubao-seed-1-6-vision-250815",
        is_active=False,
        is_fallback=True,
    )
    primary_stub = _StubRouteAnalyzer([error], provider_label="openai-main")
    fallback_stub = _StubRouteAnalyzer([{"never": True}], provider_label="volc-backup")

    class Repository:
        async def get_active_profile(self) -> AiProviderProfile:
            return primary_profile

        async def get_fallback_profile(self) -> AiProviderProfile | None:
            return fallback_profile

    def fake_build(settings, profile, cipher, *, environment):
        del settings, cipher, environment
        stub = primary_stub if profile.key == "openai-main" else fallback_stub
        return profile_runtime.AnalyzerRuntime(
            analyzer=stub,  # type: ignore[arg-type]
            provider=profile.key,
            model=profile.model,
            cli_version="official-test/1.0",
            supports_vision=True,
        )

    monkeypatch.setattr(
        "app.workers.analysis.providers.build_profile_runtime", fake_build
    )
    resolver = ConfiguredAnalyzerResolver(
        Settings(app_env="test", analysis_enabled=True, _env_file=None),
        Repository(),  # type: ignore[arg-type]
        _Cipher(),  # type: ignore[arg-type]
    )
    selection = await resolver.resolve()

    with pytest.raises(AnalysisCliError) as raised:
        await selection.analyzer.analyze(object())  # type: ignore[arg-type]
    assert raised.value.code == error.code
    assert fallback_stub.calls == 0


@pytest.mark.asyncio
async def test_failover_rejects_text_only_fallback_for_video_tasks(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    primary_profile = _profile(
        key="openai-main",
        engine=AiProviderEngine.OPENAI,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
    )
    fallback_profile = _profile(
        key="deepseek-backup",
        engine=AiProviderEngine.DEEPSEEK,
        base_url="https://api.deepseek.com",
        model="deepseek-chat",
        is_active=False,
        is_fallback=True,
    )
    primary_stub = _StubRouteAnalyzer(
        [AnalysisCliError("analysis_provider_rate_limited", no_model_execution=True)],
        provider_label="openai-main",
    )
    fallback_stub = _StubRouteAnalyzer(
        [{"never": True}], provider_label="deepseek-backup"
    )

    class Repository:
        async def get_active_profile(self) -> AiProviderProfile:
            return primary_profile

        async def get_fallback_profile(self) -> AiProviderProfile | None:
            return fallback_profile

    def fake_build(settings, profile, cipher, *, environment):
        del settings, cipher, environment
        is_primary = profile.key == "openai-main"
        return profile_runtime.AnalyzerRuntime(
            analyzer=primary_stub if is_primary else fallback_stub,  # type: ignore[arg-type]
            provider=profile.key,
            model=profile.model,
            cli_version="official-test/1.0",
            supports_vision=is_primary,
        )

    monkeypatch.setattr(
        "app.workers.analysis.providers.build_profile_runtime", fake_build
    )
    resolver = ConfiguredAnalyzerResolver(
        Settings(app_env="test", analysis_enabled=True, _env_file=None),
        Repository(),  # type: ignore[arg-type]
        _Cipher(),  # type: ignore[arg-type]
    )
    selection = await resolver.resolve()

    with pytest.raises(AnalysisCliError) as raised:
        await selection.analyzer.analyze(object())  # type: ignore[arg-type]
    assert raised.value.code == "analysis_provider_rate_limited"
    assert fallback_stub.calls == 0

    # Same text-only fallback IS allowed for text screenplay tasks
    primary_stub._outcomes.append(
        AnalysisCliError("analysis_provider_rate_limited", no_model_execution=True)
    )
    screenplay_selection = await resolver.resolve()
    result = await screenplay_selection.analyzer.analyze_screenplay(object())  # type: ignore[arg-type,attr-defined]
    assert result == {"never": True}
    assert fallback_stub.calls == 1
