from __future__ import annotations

import asyncio

import httpx
import pytest
from app.integrations.ai_api.errors import AnalysisCliError
from app.integrations.ai_api.http import GatewayTransport, request_json, status_error
from app.services.ai_provider_models import AiProviderEngine


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("method", "suffix"), [("GET", "/models"), ("POST", "/chat/completions")]
)
async def test_requests_are_routed_to_private_gateway(
    monkeypatch: pytest.MonkeyPatch, method: str, suffix: str
) -> None:
    base = "https://ark.cn-beijing.volces.com/api/v3"

    async def capture(
        self: httpx.AsyncHTTPTransport, request: httpx.Request
    ) -> httpx.Response:
        assert str(request.url) == "http://gateway/internal/model"
        assert request.headers["host"] == "gateway"
        assert request.headers["x-engine"] == "volcengine"
        assert request.headers["x-official-base"] == base
        assert request.method == method
        return httpx.Response(200, json={})

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", capture)
    async with httpx.AsyncClient(
        transport=GatewayTransport(AiProviderEngine.VOLCENGINE)
    ) as client:
        await client.request(method, base + suffix)


def test_gateway_failure_does_not_prove_non_execution() -> None:
    assert not status_error(502).no_model_execution
    assert status_error(424).outcome_known


@pytest.mark.parametrize("cancel_parent", [True, False])
async def test_cancellation_joins_inflight_transport(cancel_parent: bool) -> None:
    started, stopped, cancelled = asyncio.Event(), asyncio.Event(), asyncio.Event()
    release = asyncio.Event()

    async def upstream(request: httpx.Request) -> httpx.Response:
        started.set()
        try:
            await release.wait()
            return httpx.Response(200, json={})
        finally:
            stopped.set()

    pending = asyncio.create_task(
        request_json(
            "POST",
            "https://api.openai.com/v1/chat/completions",
            engine=AiProviderEngine.OPENAI,
            maximum_bytes=100,
            timeout_seconds=5,
            cancel_event=cancelled,
            transport=httpx.MockTransport(upstream),
        )
    )
    try:
        await asyncio.wait_for(started.wait(), timeout=2)
        if cancel_parent:
            pending.cancel()
        else:
            cancelled.set()
        with pytest.raises(asyncio.CancelledError):
            await pending
        assert stopped.is_set()
    finally:
        release.set()
        await asyncio.gather(pending, return_exceptions=True)


@pytest.mark.parametrize(
    "engine,base",
    [
        (AiProviderEngine.OPENAI, "https://api.openai.com/v1"),
        (AiProviderEngine.DEEPSEEK, "https://api.deepseek.com"),
        (AiProviderEngine.VOLCENGINE, "https://ark.cn-beijing.volces.com/api/v3"),
    ],
)
async def test_unreachable_socket_has_no_direct_fallback(monkeypatch, engine, base):
    targets = []

    async def unavailable(self, request):
        targets.append(str(request.url))
        raise httpx.ConnectError("unavailable")

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", unavailable)
    with pytest.raises(AnalysisCliError) as error:
        await request_json(
            "POST",
            base + "/chat/completions",
            engine=engine,
            maximum_bytes=100,
            timeout_seconds=1,
        )
    assert error.value.no_model_execution
    assert targets == ["http://gateway/internal/model"]
