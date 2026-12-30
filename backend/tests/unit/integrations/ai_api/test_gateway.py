from __future__ import annotations

import asyncio

import httpx
import pytest
from app.integrations.ai_api.errors import AnalysisCliError
from app.integrations.ai_api.http import request_json, status_error


@pytest.mark.asyncio
@pytest.mark.parametrize("operation", ["probe", "turn"])
async def test_requests_use_only_agent_operations(monkeypatch, operation):
    async def capture(self, request):
        assert str(request.url) == "http://gateway/internal/" + operation
        assert request.headers["host"] == "gateway"
        assert "x-official-base" not in request.headers
        assert "x-engine" not in request.headers
        assert request.method == "POST"
        return httpx.Response(200, json={})

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", capture)
    await request_json(
        operation, body={}, api_key="test", maximum_bytes=100, timeout_seconds=1
    )


async def test_unknown_operation_has_no_network_effect(monkeypatch):
    async def capture(self, request):
        pytest.fail("unexpected dispatch")

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", capture)
    with pytest.raises(AnalysisCliError):
        await request_json(
            "https://example.com/",
            body={},
            api_key="test",
            maximum_bytes=100,
            timeout_seconds=1,
        )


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
            "turn",
            body={},
            api_key="test",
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


@pytest.mark.parametrize("engine", ["openai", "deepseek", "volcengine"])
async def test_unreachable_socket_has_no_direct_fallback(monkeypatch, engine):
    targets = []

    async def unavailable(self, request):
        targets.append(str(request.url))
        raise httpx.ConnectError("unavailable")

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", unavailable)
    with pytest.raises(AnalysisCliError) as error:
        await request_json(
            "turn",
            body={"engine": engine},
            api_key="test",
            maximum_bytes=100,
            timeout_seconds=1,
        )
    assert error.value.no_model_execution
    assert targets == ["http://gateway/internal/turn"]


@pytest.mark.parametrize("key", ["", " ", "broken\nheader", "非 ASCII"])
async def test_invalid_credential_never_opens_socket(monkeypatch, key):
    async def capture(self, request):
        pytest.fail("unexpected dispatch")

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", capture)
    with pytest.raises(AnalysisCliError, match="analysis_cli_not_authenticated"):
        await request_json(
            "turn", body={}, api_key=key, maximum_bytes=100, timeout_seconds=1
        )
