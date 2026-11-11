from __future__ import annotations

import json

import httpx
import pytest
from app.integrations.ai_api.catalog import OfficialAiProviderProbe
from app.services.ai_provider_models import AiProviderEngine


@pytest.mark.asyncio
async def test_probe_volcengine_payg_queries_v3_models_and_inference_without_v1() -> (
    None
):
    seen: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.method, str(request.url)))
        assert request.headers["authorization"] == "Bearer ark-test-key"
        if request.url.path.endswith("/models"):
            return httpx.Response(
                200,
                json={
                    "data": [
                        {"id": "doubao-seed-2-0-lite"},
                        {"id": "deepseek-v3-250324"},
                    ]
                },
            )
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": "OK"}}]},
        )

    probe = OfficialAiProviderProbe(transport=httpx.MockTransport(handler))
    result = await probe.probe(
        engine=AiProviderEngine.VOLCENGINE,
        base_url="https://ark.cn-beijing.volces.com/api/v3",
        model="doubao-seed-2-0-lite",
        api_key="ark-test-key",
    )

    assert seen == [
        ("GET", "https://ark.cn-beijing.volces.com/api/v3/models"),
        ("POST", "https://ark.cn-beijing.volces.com/api/v3/chat/completions"),
    ]
    assert result.ok is True
    assert result.status == "ok"
    assert result.models_endpoint_supported is True
    assert result.chat_endpoint_reachable is True
    assert result.supports_vision is True
    assert result.discovered_models == ("doubao-seed-2-0-lite", "deepseek-v3-250324")


@pytest.mark.asyncio
async def test_probe_volcengine_coding_plan_skips_models_and_reaches_chat() -> None:
    seen: list[tuple[str, str, dict[str, object]]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8")) if request.content else {}
        seen.append((request.method, str(request.url), body))
        return httpx.Response(200, json={"choices": [{"message": {"content": "OK"}}]})

    probe = OfficialAiProviderProbe(transport=httpx.MockTransport(handler))
    result = await probe.probe(
        engine=AiProviderEngine.VOLCENGINE,
        base_url="https://ark.cn-beijing.volces.com/api/coding/v3",
        model="ark-code-latest",
        api_key="coding-test-key",
    )

    assert len(seen) == 1
    assert seen[0][0] == "POST"
    assert (
        seen[0][1] == "https://ark.cn-beijing.volces.com/api/coding/v3/chat/completions"
    )
    assert seen[0][2]["model"] == "ark-code-latest"
    assert result.ok is True
    assert result.status == "models_unsupported_chat_ok"
    assert result.models_endpoint_supported is False
    assert result.chat_endpoint_reachable is True
    assert result.supports_vision is False


@pytest.mark.asyncio
async def test_probe_short_circuits_on_401_and_handles_timeout() -> None:
    calls: list[str] = []

    def auth_fail_handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        return httpx.Response(401, json={"error": {"message": "Unauthorized"}})

    auth_probe = OfficialAiProviderProbe(
        transport=httpx.MockTransport(auth_fail_handler)
    )
    auth_result = await auth_probe.probe(
        engine=AiProviderEngine.OPENAI,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
        api_key="bad-key",
    )

    assert len(calls) == 1
    assert auth_result.ok is False
    assert auth_result.status == "auth_failed"
    assert auth_result.http_status == 401
    assert auth_result.chat_endpoint_reachable is False

    def timeout_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timed out", request=request)

    timeout_probe = OfficialAiProviderProbe(
        transport=httpx.MockTransport(timeout_handler)
    )
    timeout_result = await timeout_probe.probe(
        engine=AiProviderEngine.DEEPSEEK,
        base_url="https://api.deepseek.com",
        model="deepseek-chat",
        api_key="ds-key",
    )
    assert timeout_result.ok is False
    assert timeout_result.status == "timeout"
    assert timeout_result.chat_endpoint_reachable is False
