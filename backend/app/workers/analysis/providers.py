"""Provider profile resolver with immutable cache and per-task failover wrappers."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path
from typing import cast

from app.core.config import Settings
from app.core.security.ai_provider_cipher import FernetAiProviderSecretCipher
from app.integrations.ai_api.errors import AnalysisCliError
from app.services.ai_providers import AiProviderProfile, AiProviderRepository
from app.services.analysis_execution.ports import (
    AnalyzerSelection,
    VideoAnalyzer,
)
from app.workers.analysis.failover import ExecutionRoute, FailoverAnalyzer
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
    """Resolve active and fallback profiles into isolated per-task selections."""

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
        self._cached_routes: (
            tuple[ExecutionRoute, ExecutionRoute | None, str] | None
        ) = None

    async def resolve(self) -> AnalyzerSelection:
        if not self._settings.analysis_enabled:
            raise AnalysisCliError("analysis_cli_unavailable")
        primary_profile = await self._repository.get_active_profile()
        if primary_profile is None:
            raise AnalysisCliError("analysis_cli_unavailable")
        get_fallback = getattr(self._repository, "get_fallback_profile", None)
        fallback_profile = await get_fallback() if callable(get_fallback) else None
        if fallback_profile is not None and fallback_profile.key == primary_profile.key:
            fallback_profile = None

        stamp = (_profile_stamp(primary_profile), _profile_stamp(fallback_profile))
        if self._cached_stamp != stamp or self._cached_routes is None:
            environment = authentication_environment()
            primary_route = self._build_route(primary_profile, environment=environment)
            fallback_route = (
                self._build_route(fallback_profile, environment=environment)
                if fallback_profile is not None
                else None
            )
            combined_binding = (
                primary_route.binding_sha256
                if fallback_route is None
                else hashlib.sha256(
                    f"{primary_route.binding_sha256}:{fallback_route.binding_sha256}".encode()
                ).hexdigest()
            )
            self._cached_stamp = stamp
            self._cached_routes = (primary_route, fallback_route, combined_binding)

        primary_route, fallback_route, combined_binding = self._cached_routes
        if fallback_route is None:
            return AnalyzerSelection(
                analyzer=cast(VideoAnalyzer, primary_route.analyzer),
                provider=primary_route.provider,
                model=primary_route.model,
                cli_version=primary_route.cli_version,
                binding_sha256=combined_binding,
                supports_vision=primary_route.supports_vision,
                fallback_route=None,
                route_tracker=primary_route.info,
            )

        router = FailoverAnalyzer(primary_route, fallback=fallback_route)
        return AnalyzerSelection(
            analyzer=cast(VideoAnalyzer, router),
            provider=primary_route.provider,
            model=primary_route.model,
            cli_version=primary_route.cli_version,
            binding_sha256=combined_binding,
            supports_vision=primary_route.supports_vision,
            fallback_route=fallback_route.info(),
            route_tracker=router.executed_route,
            route_sync=router.sync_executed_route,
        )

    def _build_route(
        self,
        profile: AiProviderProfile,
        *,
        environment: dict[str, str],
    ) -> ExecutionRoute:
        runtime = build_profile_runtime(
            self._settings,
            profile,
            self._cipher,
            environment=environment,
        )
        return ExecutionRoute(
            analyzer=runtime.analyzer,
            provider=runtime.provider,
            model=runtime.model,
            cli_version=runtime.cli_version,
            binding_sha256=compute_profile_binding_sha256(
                self._settings, profile, runtime
            ),
            supports_vision=runtime.supports_vision,
        )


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
