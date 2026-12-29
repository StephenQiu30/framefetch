"""Bounded JSON transport shared by official AI API integrations."""

from __future__ import annotations

import asyncio
import json
from typing import Any

import httpx

from app.integrations.ai_api.errors import AnalysisCliError
from app.services.ai_provider_models import AiProviderEngine
from app.services.ai_provider_presets import normalize_official_base_url


class GatewayTransport(httpx.AsyncHTTPTransport):
    """Route the two official API operations over a private Unix socket."""

    def __init__(self, engine: AiProviderEngine) -> None:
        super().__init__(uds="/run/framefetch/gateway.sock", trust_env=False)
        self._engine = engine

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        suffix = {"GET": "/models", "POST": "/chat/completions"}.get(request.method)
        url = str(request.url)
        if not suffix or not url.endswith(suffix):
            raise httpx.UnsupportedProtocol("unknown gateway operation")
        base = normalize_official_base_url(self._engine, url.removesuffix(suffix))
        request.url = httpx.URL("http://gateway/internal/model")
        request.headers["host"] = "gateway"
        request.headers["x-engine"] = self._engine.value
        request.headers["x-official-base"] = base
        return await super().handle_async_request(request)


async def _await_with_cancel(coro: Any, cancel_event: asyncio.Event | None) -> Any:
    if cancel_event is None:
        return await coro
    if cancel_event.is_set():
        raise asyncio.CancelledError
    task = asyncio.create_task(coro)
    cancel_task = asyncio.create_task(cancel_event.wait())
    try:
        done, _ = await asyncio.wait(
            {task, cancel_task},
            return_when=asyncio.FIRST_COMPLETED,
        )
        if cancel_task in done and cancel_event.is_set():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
            raise asyncio.CancelledError
        return await task
    finally:
        if not cancel_task.done():
            cancel_task.cancel()
            try:
                await cancel_task
            except asyncio.CancelledError:
                pass


async def request_json(
    method: str,
    url: str,
    *,
    engine: AiProviderEngine,
    timeout_seconds: float,
    maximum_bytes: int,
    headers: dict[str, str] | None = None,
    body: dict[str, Any] | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
    cancel_event: asyncio.Event | None = None,
) -> dict[str, Any]:
    if cancel_event is not None and cancel_event.is_set():
        raise asyncio.CancelledError

    async def _send() -> dict[str, Any]:
        async with asyncio.timeout(timeout_seconds):
            async with httpx.AsyncClient(
                timeout=timeout_seconds,
                follow_redirects=False,
                transport=transport or GatewayTransport(engine),
                trust_env=False,
            ) as client:
                async with client.stream(
                    method, url, headers=headers, json=body
                ) as response:
                    if response.status_code != 200:
                        raise status_error(response.status_code)
                    raw = bytearray()
                    async for chunk in response.aiter_bytes():
                        if cancel_event is not None and cancel_event.is_set():
                            raise asyncio.CancelledError
                        raw.extend(chunk)
                        if len(raw) > maximum_bytes:
                            raise AnalysisCliError(
                                "analysis_resource_limit", outcome_known=True
                            )
        value = json.loads(raw)
        if not isinstance(value, dict):
            raise AnalysisCliError("invalid_model_output", outcome_known=True)
        error = value.get("error")
        if isinstance(error, dict):
            code = error.get("code")
            raise status_error(code if isinstance(code, int) else 500)
        return value

    try:
        result: dict[str, Any] = await _await_with_cancel(_send(), cancel_event)
        return result
    except asyncio.CancelledError:
        raise
    except AnalysisCliError:
        raise
    except (httpx.ConnectError, httpx.ConnectTimeout):
        raise AnalysisCliError("analysis_cli_failed", no_model_execution=True) from None
    except (httpx.TimeoutException, TimeoutError):
        raise AnalysisCliError(
            "analysis_cli_timeout", no_model_execution=False
        ) from None
    except httpx.HTTPError:
        raise AnalysisCliError(
            "analysis_cli_failed", no_model_execution=False
        ) from None
    except (ValueError, UnicodeError):
        raise AnalysisCliError("invalid_model_output", outcome_known=True) from None


def status_error(status: int) -> AnalysisCliError:
    if status == 424:
        return AnalysisCliError("invalid_model_output", outcome_known=True)
    if status in {401, 403}:
        return AnalysisCliError(
            "analysis_cli_not_authenticated", no_model_execution=True
        )
    if status == 402:
        return AnalysisCliError(
            "analysis_provider_usage_limited", no_model_execution=True
        )
    if status == 429:
        return AnalysisCliError(
            "analysis_provider_rate_limited", no_model_execution=True
        )
    if status in {400, 404, 422}:
        return AnalysisCliError("analysis_cli_unsupported", no_model_execution=True)
    # The gateway maps indeterminate upstream and network errors to 502.
    if 500 <= status <= 599 and status != 502:
        return AnalysisCliError("analysis_cli_failed", no_model_execution=True)
    return AnalysisCliError("analysis_cli_failed", no_model_execution=False)
