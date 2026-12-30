"""Bounded RPC client for the private Pi agent. No external HTTP targets."""

from __future__ import annotations

import asyncio
import json
from typing import Any, Literal

import httpx

from app.integrations.ai_api.errors import AnalysisCliError
from app.services.ai_provider_models import AiProviderEngine
from app.services.ai_provider_presets import (
    normalize_official_base_url,
    preset_for_profile,
)


def profile_reference(
    engine: AiProviderEngine, base_url: str, model: str
) -> dict[str, str]:
    canonical = normalize_official_base_url(engine, base_url)
    preset = preset_for_profile(engine, canonical)
    if not preset or canonical != preset.base_url:
        # Do not silently route a historical regional endpoint to another host.
        raise AnalysisCliError("analysis_cli_unsupported", no_model_execution=True)
    return {"engine": engine.value, "preset_id": preset.id, "model": model.strip()}


async def _await_with_cancel(coro: Any, cancel_event: asyncio.Event | None) -> Any:
    if cancel_event is None:
        return await coro
    task = asyncio.create_task(coro)
    cancel_task = asyncio.create_task(cancel_event.wait())
    try:
        done, _ = await asyncio.wait(
            {task, cancel_task},
            return_when=asyncio.FIRST_COMPLETED,
        )
        if cancel_task in done and cancel_event.is_set():
            raise asyncio.CancelledError
        return await task
    finally:
        # Direct cancellation of the lease supervisor must close the socket too.
        task.cancel()
        cancel_task.cancel()
        await asyncio.gather(task, cancel_task, return_exceptions=True)


async def request_json(
    operation: Literal["turn", "probe"],
    *,
    api_key: str,
    timeout_seconds: float,
    maximum_bytes: int,
    body: dict[str, Any],
    transport: httpx.AsyncBaseTransport | None = None,
    cancel_event: asyncio.Event | None = None,
) -> dict[str, Any]:
    if operation not in {"turn", "probe"}:
        raise AnalysisCliError("analysis_cli_unsupported", no_model_execution=True)
    if not api_key.strip() or not api_key.isascii() or not api_key.isprintable():
        raise AnalysisCliError(
            "analysis_cli_not_authenticated", no_model_execution=True
        )
    if cancel_event is not None and cancel_event.is_set():
        raise asyncio.CancelledError

    async def _send() -> dict[str, Any]:
        async with asyncio.timeout(timeout_seconds):
            async with httpx.AsyncClient(
                timeout=timeout_seconds,
                follow_redirects=False,
                transport=transport
                or httpx.AsyncHTTPTransport(
                    uds="/run/framefetch/gateway.sock", trust_env=False
                ),
                trust_env=False,
            ) as client:
                async with client.stream(
                    "POST",
                    "http://gateway/internal/" + operation,
                    headers={"Authorization": "Bearer " + api_key.strip()},
                    json=body,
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
