"""Single-hop execution routing and failover wrapper for official AI providers."""

from __future__ import annotations

import asyncio
from collections.abc import Mapping
from dataclasses import dataclass

from app.integrations.ai_api.errors import AnalysisCliError
from app.services.analysis_execution.ports import ExecutionRouteInfo, call_analyzer

_FAILOVER_ERROR_CODES = frozenset(
    {"analysis_provider_rate_limited", "analysis_cli_failed"}
)


@dataclass(frozen=True, slots=True)
class ExecutionRoute:
    """Immutable binding metadata and analyzer adapter for one provider route."""

    analyzer: object
    provider: str
    model: str
    cli_version: str
    binding_sha256: str
    supports_vision: bool = True

    def info(self) -> ExecutionRouteInfo:
        return ExecutionRouteInfo(
            provider=self.provider,
            model=self.model,
            cli_version=self.cli_version,
            binding_sha256=self.binding_sha256,
            supports_vision=self.supports_vision,
        )


def _is_failover_eligible(error: Exception) -> bool:
    return (
        getattr(error, "no_model_execution", False) is True
        and getattr(error, "code", None) in _FAILOVER_ERROR_CODES
    )


class FailoverAnalyzer:
    """Per-task single-hop failover router that never mutates cached resolvers.

    Failover switches at most once from primary to fallback, only when the failure
    occurred before model execution (`no_model_execution=True`) due to HTTP 429 or
    5xx/transport unavailability, and only when the fallback satisfies capability.
    """

    def __init__(
        self,
        primary: ExecutionRoute,
        *,
        fallback: ExecutionRoute | None = None,
    ) -> None:
        self._primary = primary
        self._fallback = fallback
        self._active: ExecutionRoute = primary
        self._switched = False

    @property
    def supports_skill_images(self) -> bool:
        return bool(
            getattr(
                self._active.analyzer,
                "supports_skill_images",
                self._active.supports_vision,
            )
        )

    def executed_route(self) -> ExecutionRouteInfo:
        return self._active.info()

    def sync_executed_route(self, payload: Mapping[str, object]) -> None:
        provider = payload.get("provider")
        model = payload.get("model")
        if (
            self._fallback is not None
            and provider == self._fallback.provider
            and model == self._fallback.model
        ):
            self._active = self._fallback
            self._switched = True
            return
        if provider == self._primary.provider and model == self._primary.model:
            self._active = self._primary

    async def analyze(
        self,
        request: object,
        *,
        cancel_event: asyncio.Event | None = None,
    ) -> object:
        return await self._invoke(
            "analyze",
            request,
            requires_vision=True,
            cancel_event=cancel_event,
        )

    async def analyze_screenplay(
        self,
        request: object,
        *,
        cancel_event: asyncio.Event | None = None,
    ) -> object:
        return await self._invoke(
            "analyze_screenplay",
            request,
            requires_vision=False,
            cancel_event=cancel_event,
        )

    async def synthesize_screenplay_analysis(
        self,
        request: object,
        *,
        cancel_event: asyncio.Event | None = None,
    ) -> object:
        return await self._invoke(
            "synthesize_screenplay_analysis",
            request,
            requires_vision=False,
            cancel_event=cancel_event,
        )

    async def generate_content(
        self,
        request: object,
        *,
        cancel_event: asyncio.Event | None = None,
    ) -> object:
        return await self._invoke(
            "generate_content",
            request,
            requires_vision=False,
            cancel_event=cancel_event,
        )

    def _can_failover(
        self,
        route: ExecutionRoute,
        error: Exception,
        *,
        requires_vision: bool,
    ) -> bool:
        if self._switched or route is not self._primary or self._fallback is None:
            return False
        if requires_vision and not self._fallback.supports_vision:
            return False
        return _is_failover_eligible(error)

    async def _invoke(
        self,
        method_name: str,
        request: object,
        *,
        requires_vision: bool,
        cancel_event: asyncio.Event | None,
    ) -> object:
        route = self._active
        if requires_vision and not route.supports_vision:
            raise AnalysisCliError("analysis_cli_unsupported", no_model_execution=True)
        try:
            return await call_analyzer(
                getattr(route.analyzer, method_name),
                request,
                cancel_event=cancel_event,
            )
        except Exception as error:
            if not self._can_failover(route, error, requires_vision=requires_vision):
                raise
            assert self._fallback is not None
            self._active = self._fallback
            self._switched = True
            return await call_analyzer(
                getattr(self._fallback.analyzer, method_name),
                request,
                cancel_event=cancel_event,
            )
