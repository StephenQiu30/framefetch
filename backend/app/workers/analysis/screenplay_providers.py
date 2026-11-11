from __future__ import annotations

from typing import cast

from app.integrations.ai_api.errors import AnalysisCliError
from app.services.analysis_execution.ports import (
    AnalyzerResolver,
    ScreenplayAnalyzer,
    ScreenplayAnalyzerSelection,
)


class ConfiguredScreenplayAnalyzerResolver:
    """Reuse provider selection while requiring a no-tool screenplay adapter."""

    def __init__(self, resolver: AnalyzerResolver) -> None:
        self._resolver = resolver

    async def resolve_screenplay(self) -> ScreenplayAnalyzerSelection:
        selection = await self._resolver.resolve()
        analyze = getattr(selection.analyzer, "analyze_screenplay", None)
        synthesize = getattr(selection.analyzer, "synthesize_screenplay_analysis", None)
        if not callable(analyze) or not callable(synthesize):
            raise AnalysisCliError("analysis_cli_unsupported")
        return ScreenplayAnalyzerSelection(
            analyzer=cast(ScreenplayAnalyzer, selection.analyzer),
            provider=selection.provider,
            model=selection.model,
            cli_version=selection.cli_version,
            binding_sha256=selection.binding_sha256,
            supports_vision=selection.supports_vision,
            fallback_route=selection.fallback_route,
            route_tracker=selection.route_tracker,
            route_sync=selection.route_sync,
        )
