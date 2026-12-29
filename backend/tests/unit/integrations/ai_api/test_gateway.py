from __future__ import annotations

import httpx
import pytest
from app.integrations.ai_api.http import GatewayTransport, status_error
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
