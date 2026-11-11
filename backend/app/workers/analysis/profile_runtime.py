"""Runtime adapter construction and deterministic binding hashes for official APIs."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from importlib.metadata import version

from app.core.config import Settings
from app.core.security.ai_provider_cipher import FernetAiProviderSecretCipher
from app.integrations.ai_api.analyzer import ApiAnalyzer
from app.integrations.ai_api.client import build_model
from app.integrations.ai_api.config import ApiAdapterConfig
from app.integrations.ai_api.errors import AnalysisCliError
from app.services.ai_provider_models import (
    AiProviderAuthMode,
    AiProviderEngine,
    AiProviderError,
    AiProviderProfile,
)
from app.services.ai_provider_presets import (
    model_supports_vision,
    normalize_official_base_url,
)
from app.services.analysis_execution.ports import VideoAnalyzer
from app.workers.analysis.media_preflight import media_preflight


@dataclass(frozen=True, slots=True)
class AnalyzerRuntime:
    """Resolved runtime adapter plus capability and version provenance."""

    analyzer: VideoAnalyzer
    provider: str
    model: str
    cli_version: str
    supports_vision: bool


def build_profile_runtime(
    settings: Settings,
    profile: AiProviderProfile,
    cipher: FernetAiProviderSecretCipher,
    *,
    environment: Mapping[str, str],
) -> AnalyzerRuntime:
    """Build an official API analyzer runtime for an admin-configured profile."""
    factory = _RUNTIME_FACTORIES.get(profile.engine)
    if factory is None:
        raise AnalysisCliError("analysis_cli_unsupported")
    return factory(settings, profile, cipher, environment)


def compute_profile_binding_sha256(
    settings: Settings,
    profile: AiProviderProfile,
    runtime: AnalyzerRuntime,
) -> str:
    """Compute a deterministic binding hash covering profile, policy, and capability."""
    credential_digest = hashlib.sha256(profile.credential_ciphertext or b"").hexdigest()
    payload = {
        "profile": [
            profile.key,
            profile.display_name,
            profile.engine.value,
            profile.auth_mode.value,
            profile.base_url,
            profile.model,
            profile.updated_at.isoformat(),
            credential_digest,
        ],
        "policy": [
            str(settings.analysis_ffmpeg_binary),
            str(settings.analysis_ffprobe_binary),
            settings.analysis_timeout_seconds,
            settings.analysis_max_stdout_bytes,
            settings.analysis_max_stderr_bytes,
            settings.analysis_max_workspace_bytes,
            settings.analysis_max_workspace_files,
            settings.analysis_max_frames,
            settings.analysis_max_image_bytes,
            settings.analysis_workspace_poll_seconds,
            settings.analysis_terminate_grace_seconds,
        ],
        "runtime": [
            runtime.model,
            runtime.cli_version,
            runtime.supports_vision,
        ],
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


def _api_runtime(
    settings: Settings,
    profile: AiProviderProfile,
    cipher: FernetAiProviderSecretCipher,
    environment: Mapping[str, str],
) -> AnalyzerRuntime:
    if profile.auth_mode is not AiProviderAuthMode.API_KEY:
        raise AnalysisCliError("analysis_cli_unsupported")
    try:
        base_url = normalize_official_base_url(profile.engine, profile.base_url)
    except AiProviderError as exc:
        raise AnalysisCliError("analysis_cli_not_authenticated") from exc
    secret = _profile_secret(profile, cipher, base_url=base_url)
    ffmpeg, ffprobe = media_preflight(
        ffmpeg_binary=settings.analysis_ffmpeg_binary,
        ffprobe_binary=settings.analysis_ffprobe_binary,
        environment=environment,
    )
    supports_vision = model_supports_vision(
        profile.engine, profile.model, base_url=base_url
    )
    config = ApiAdapterConfig(
        model=profile.model,
        base_url=base_url,
        ffmpeg=ffmpeg,
        ffprobe=ffprobe,
        timeout_seconds=settings.analysis_timeout_seconds,
        max_stdout_bytes=settings.analysis_max_stdout_bytes,
        max_stderr_bytes=settings.analysis_max_stderr_bytes,
        max_workspace_bytes=settings.analysis_max_workspace_bytes,
        max_workspace_files=settings.analysis_max_workspace_files,
        max_frames=settings.analysis_max_frames,
        max_image_bytes=settings.analysis_max_image_bytes,
        workspace_poll_seconds=settings.analysis_workspace_poll_seconds,
        terminate_grace_seconds=settings.analysis_terminate_grace_seconds,
    )
    model = build_model(config, secret, engine=profile.engine)
    label = f"official-{profile.engine.value}/httpx-{version('httpx')}"
    analyzer = ApiAnalyzer(config, model=model)
    return AnalyzerRuntime(
        analyzer=analyzer,
        provider=profile.key,
        model=profile.model,
        cli_version=label,
        supports_vision=supports_vision,
    )


def _profile_secret(
    profile: AiProviderProfile,
    cipher: FernetAiProviderSecretCipher,
    *,
    base_url: str,
) -> str:
    if (
        not base_url
        or profile.credential_ciphertext is None
        or profile.credential_key_id is None
    ):
        raise AnalysisCliError("analysis_cli_not_authenticated")
    return cipher.decrypt(
        profile.key, profile.credential_ciphertext, profile.credential_key_id
    )


_RUNTIME_FACTORIES: Mapping[
    AiProviderEngine,
    Callable[
        [Settings, AiProviderProfile, FernetAiProviderSecretCipher, Mapping[str, str]],
        AnalyzerRuntime,
    ],
] = {
    AiProviderEngine.VOLCENGINE: _api_runtime,
    AiProviderEngine.DEEPSEEK: _api_runtime,
    AiProviderEngine.OPENAI: _api_runtime,
}
