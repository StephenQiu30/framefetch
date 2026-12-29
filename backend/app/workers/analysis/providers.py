"""Resolve an official provider for one analysis without retaining its credential."""

from __future__ import annotations

import asyncio
from pathlib import Path

from app.core.config import Settings
from app.core.security.ai_provider_cipher import FernetAiProviderSecretCipher
from app.integrations.ai_api.errors import AnalysisCliError
from app.integrations.process import tool_environment
from app.services.ai_providers import AiProviderRepository
from app.services.analysis_execution.ports import AnalyzerSelection
from app.workers.analysis.media_preflight import media_preflight
from app.workers.analysis.profile_runtime import (
    build_profile_runtime,
    compute_profile_binding_sha256,
)


class ConfiguredAnalyzerResolver:
    """Resolve the active official provider profile for the current execution."""

    def __init__(
        self,
        settings: Settings,
        repository: AiProviderRepository,
        cipher: FernetAiProviderSecretCipher,
    ) -> None:
        self._settings = settings
        self._repository = repository
        self._cipher = cipher
        self._tools: tuple[Path, Path] | None = None
        self._tools_lock = asyncio.Lock()

    async def _media_tools(self) -> tuple[Path, Path]:
        # Only the binaries are fixed for the lifetime of the process.
        async with self._tools_lock:
            if self._tools is None:
                self._tools = await asyncio.to_thread(
                    media_preflight,
                    ffmpeg_binary=self._settings.analysis_ffmpeg_binary,
                    ffprobe_binary=self._settings.analysis_ffprobe_binary,
                    environment=tool_environment(
                        self._settings.analysis_workspace_root
                    ),
                )
            return self._tools

    async def resolve(self) -> AnalyzerSelection:
        if not self._settings.analysis_enabled:
            raise AnalysisCliError("analysis_cli_unavailable")
        primary_profile = await self._repository.get_active_profile()
        if primary_profile is None:
            raise AnalysisCliError("analysis_cli_unavailable")

        runtime = build_profile_runtime(
            self._settings,
            primary_profile,
            self._cipher,
            media_tools=await self._media_tools(),
        )
        return AnalyzerSelection(
            analyzer=runtime.analyzer,
            provider=runtime.provider,
            model=runtime.model,
            cli_version=runtime.cli_version,
            binding_sha256=compute_profile_binding_sha256(
                self._settings, primary_profile, runtime
            ),
            supports_vision=runtime.supports_vision,
        )
