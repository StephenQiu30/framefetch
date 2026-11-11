"""Official active provider resolver with immutable selection cache."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path

from app.core.config import Settings
from app.core.security.ai_provider_cipher import FernetAiProviderSecretCipher
from app.integrations.ai_api.errors import AnalysisCliError
from app.services.ai_providers import AiProviderProfile, AiProviderRepository
from app.services.analysis_execution.ports import AnalyzerSelection
from app.workers.analysis.profile_runtime import (
    build_profile_runtime,
    compute_profile_binding_sha256,
)

_WINDOWS_RUNTIME_VARIABLES = ("SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT")


def _profile_stamp(profile: AiProviderProfile | None) -> object:
    if profile is None:
        return None
    return (
        profile.key,
        profile.engine.value,
        profile.base_url,
        profile.model,
        profile.updated_at,
        profile.credential_key_id,
        hashlib.sha256(profile.credential_ciphertext or b"").hexdigest(),
    )


class ConfiguredAnalyzerResolver:
    """Resolve the active official provider profile into a cached per-task selection."""

    def __init__(
        self,
        settings: Settings,
        repository: AiProviderRepository,
        cipher: FernetAiProviderSecretCipher,
    ) -> None:
        self._settings = settings
        self._repository = repository
        self._cipher = cipher
        self._cached_stamp: object = None
        self._cached_selection: AnalyzerSelection | None = None

    async def resolve(self) -> AnalyzerSelection:
        if not self._settings.analysis_enabled:
            raise AnalysisCliError("analysis_cli_unavailable")
        primary_profile = await self._repository.get_active_profile()
        if primary_profile is None:
            raise AnalysisCliError("analysis_cli_unavailable")

        stamp = _profile_stamp(primary_profile)
        if self._cached_stamp != stamp or self._cached_selection is None:
            environment = authentication_environment()
            runtime = build_profile_runtime(
                self._settings,
                primary_profile,
                self._cipher,
                environment=environment,
            )
            self._cached_stamp = stamp
            self._cached_selection = AnalyzerSelection(
                analyzer=runtime.analyzer,
                provider=runtime.provider,
                model=runtime.model,
                cli_version=runtime.cli_version,
                binding_sha256=compute_profile_binding_sha256(
                    self._settings, primary_profile, runtime
                ),
                supports_vision=runtime.supports_vision,
            )

        return self._cached_selection


def authentication_environment() -> dict[str, str]:
    """Return a clean minimal environment without inherited provider secrets."""
    environment = {
        "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
        "HOME": str(Path.home()),
        "LANG": "C.UTF-8",
        "LC_ALL": "C.UTF-8",
    }
    if os.name == "nt":
        for name in _WINDOWS_RUNTIME_VARIABLES:
            value = os.environ.get(name)
            if value:
                environment[name] = value
    return environment
