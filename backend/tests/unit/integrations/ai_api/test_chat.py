from __future__ import annotations

import asyncio
import json
from unittest.mock import Mock

import httpx
import pytest
from app.integrations.ai_api.chat import OfficialChatTransport
from app.integrations.ai_api.client import invoke_structured
from app.integrations.ai_api.errors import AnalysisCliError
from app.integrations.ai_api.tool_loop import BoundedToolLoop
from app.integrations.ai_api.tools import AnalysisToolRuntime
from app.services.ai_provider_models import AiProviderEngine

SCHEMA = {
    "type": "object",
    "properties": {"ok": {"type": "boolean"}, "summary": {"type": "string"}},
    "required": ["ok", "summary"],
    "additionalProperties": False,
}


def completion(
    content: str = '{"ok": true, "summary": "done"}',
    *,
    finish_reason: str = "stop",
) -> dict[str, object]:
    return {
        "choices": [{"finish_reason": finish_reason, "message": {"content": content}}]
    }


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("base_url", "expected_url"),
    (
        (
            "https://ark.cn-beijing.volces.com/api/v3",
            "https://ark.cn-beijing.volces.com/api/v3/chat/completions",
        ),
        (
            "https://ark.cn-beijing.volces.com/api/coding/v3",
            "https://ark.cn-beijing.volces.com/api/coding/v3/chat/completions",
        ),
        (
            "https://ark.cn-beijing.volces.com/api/plan/v3",
            "https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions",
        ),
    ),
)
async def test_volcengine_three_endpoints_preserve_v3_without_v1_suffix(
    base_url: str,
    expected_url: str,
) -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        payload = json.loads(request.content)
        assert request.headers["authorization"] == "Bearer ark-secret"
        assert "provider" not in payload
        assert payload["response_format"] == {
            "type": "json_schema",
            "json_schema": {
                "name": "framefetch_analysis",
                "strict": True,
                "schema": SCHEMA,
            },
        }
        return httpx.Response(200, json=completion())

    transport = OfficialChatTransport(
        engine=AiProviderEngine.VOLCENGINE,
        base_url=base_url,
        model="doubao-seed-2-0-lite",
        api_key="ark-secret",
        timeout_seconds=5,
        maximum_bytes=8192,
        transport=httpx.MockTransport(handler),
    )

    result = await invoke_structured(
        transport,
        prompt="Analyze video.",
        schema=SCHEMA,
        content=None,
        timeout_seconds=5,
        maximum_result_bytes=8192,
    )

    assert result == {"ok": True, "summary": "done"}
    assert len(seen) == 1
    assert str(seen[0].url) == expected_url


@pytest.mark.asyncio
async def test_openai_uses_json_schema_strict_and_supports_tool_call_roundtrip() -> (
    None
):
    seen_payloads: list[dict[str, object]] = []
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        assert str(request.url) == "https://api.openai.com/v1/chat/completions"
        payload = json.loads(request.content)
        seen_payloads.append(payload)
        if call_count == 1:
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "finish_reason": "tool_calls",
                            "message": {
                                "role": "assistant",
                                "content": None,
                                "tool_calls": [
                                    {
                                        "id": "call_1",
                                        "type": "function",
                                        "function": {
                                            "name": "probe_video",
                                            "arguments": "{}",
                                        },
                                    }
                                ],
                            },
                        }
                    ]
                },
            )
        return httpx.Response(200, json=completion())

    transport = OfficialChatTransport(
        engine=AiProviderEngine.OPENAI,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
        api_key="oai-secret",
        timeout_seconds=5,
        maximum_bytes=8192,
        transport=httpx.MockTransport(handler),
    )

    tools = [
        {
            "type": "function",
            "function": {
                "name": "probe_video",
                "description": "Probe metadata",
                "parameters": {
                    "type": "object",
                    "properties": {},
                    "additionalProperties": False,
                },
            },
        }
    ]
    turn1 = await transport.complete_turn(
        messages=[
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "Inspect video"},
                    {
                        "type": "image_url",
                        "image_url": {"url": "data:image/jpeg;base64,AA=="},
                    },
                ],
            }
        ],
        tools=tools,
        response_schema=SCHEMA,
    )
    assert len(turn1.tool_calls) == 1
    assert turn1.tool_calls[0].id == "call_1"
    assert turn1.tool_calls[0].name == "probe_video"

    turn2 = await transport.complete_turn(
        messages=[
            {"role": "user", "content": "Inspect video"},
            turn1.raw_message,
            {
                "role": "tool",
                "tool_call_id": "call_1",
                "content": '{"duration_ms":1000}',
            },
        ],
        tools=tools,
        response_schema=SCHEMA,
    )
    assert json.loads(turn2.content or "") == {"ok": True, "summary": "done"}
    assert seen_payloads[0]["response_format"] == {
        "type": "json_schema",
        "json_schema": {
            "name": "framefetch_analysis",
            "strict": True,
            "schema": SCHEMA,
        },
    }
    assert seen_payloads[0]["tools"] == tools


@pytest.mark.asyncio
async def test_deepseek_uses_json_object_prompt_guidance_and_single_repair_turn() -> (
    None
):
    calls: list[dict[str, object]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == "https://api.deepseek.com/chat/completions"
        payload = json.loads(request.content)
        calls.append(payload)
        assert payload["response_format"] == {"type": "json_object"}
        if len(calls) == 1:
            # Missing required "summary" -> triggers 1 repair retry.
            return httpx.Response(200, json=completion('{"ok": true}'))
        return httpx.Response(
            200, json=completion('{"ok": true, "summary": "repaired"}')
        )

    transport = OfficialChatTransport(
        engine=AiProviderEngine.DEEPSEEK,
        base_url="https://api.deepseek.com",
        model="deepseek-chat",
        api_key="ds-secret",
        timeout_seconds=5,
        maximum_bytes=8192,
        transport=httpx.MockTransport(handler),
    )

    result = await invoke_structured(
        transport,
        prompt="Analyze text.",
        schema=SCHEMA,
        content=None,
        timeout_seconds=5,
        maximum_result_bytes=8192,
    )

    assert result == {"ok": True, "summary": "repaired"}
    assert len(calls) == 2
    first_messages = calls[0]["messages"]
    assert isinstance(first_messages, list)
    assert "json" in json.dumps(first_messages).casefold()
    second_messages = calls[1]["messages"]
    assert isinstance(second_messages, list)
    assert len(second_messages) == len(first_messages) + 2

    # If the repaired output is still schema-invalid, fail without a 3rd call.
    always_invalid = OfficialChatTransport(
        engine=AiProviderEngine.DEEPSEEK,
        base_url="https://api.deepseek.com",
        model="deepseek-chat",
        api_key="ds-secret",
        timeout_seconds=5,
        maximum_bytes=8192,
        transport=httpx.MockTransport(
            lambda _: httpx.Response(200, json=completion('{"ok": "wrong-type"}'))
        ),
    )
    with pytest.raises(AnalysisCliError, match="invalid_model_output") as caught:
        await invoke_structured(
            always_invalid,
            prompt="Analyze.",
            schema=SCHEMA,
            content=None,
            timeout_seconds=5,
            maximum_result_bytes=8192,
        )
    assert caught.value.no_model_execution is False
    assert caught.value.outcome_known is True


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("status", "code", "no_exec"),
    (
        (401, "analysis_cli_not_authenticated", True),
        (403, "analysis_cli_not_authenticated", True),
        (402, "analysis_provider_usage_limited", True),
        (429, "analysis_provider_rate_limited", True),
        (500, "analysis_cli_failed", True),
        (503, "analysis_cli_failed", True),
    ),
)
async def test_http_errors_preserve_no_model_execution_and_sanitize_secrets(
    status: int, code: str, no_exec: bool
) -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(status, json={"error": {"message": "ds-secret leaked"}})

    transport = OfficialChatTransport(
        engine=AiProviderEngine.OPENAI,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
        api_key="ds-secret",
        timeout_seconds=2,
        maximum_bytes=4096,
        transport=httpx.MockTransport(handler),
    )
    with pytest.raises(AnalysisCliError, match=code) as caught:
        await invoke_structured(
            transport,
            prompt="Hi",
            schema=SCHEMA,
            content=None,
            timeout_seconds=2,
            maximum_result_bytes=4096,
        )
    assert caught.value.no_model_execution is no_exec
    assert "ds-secret" not in str(caught.value)
    assert caught.value.__cause__ is None
    assert len(requests) == 1


@pytest.mark.asyncio
async def test_connect_vs_read_timeout_and_disconnect_flags() -> None:
    def connect_fail(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    connect_transport = OfficialChatTransport(
        engine=AiProviderEngine.OPENAI,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
        api_key="secret",
        timeout_seconds=2,
        maximum_bytes=4096,
        transport=httpx.MockTransport(connect_fail),
    )
    with pytest.raises(AnalysisCliError, match="analysis_cli_failed") as conn_err:
        await invoke_structured(
            connect_transport,
            prompt="Hi",
            schema=SCHEMA,
            content=None,
            timeout_seconds=2,
            maximum_result_bytes=4096,
        )
    assert conn_err.value.no_model_execution is True

    async def slow_handler(_: httpx.Request) -> httpx.Response:
        await asyncio.sleep(1)
        return httpx.Response(200, json=completion())

    timeout_transport = OfficialChatTransport(
        engine=AiProviderEngine.OPENAI,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
        api_key="secret",
        timeout_seconds=0.01,
        maximum_bytes=4096,
        transport=httpx.MockTransport(slow_handler),
    )
    with pytest.raises(AnalysisCliError, match="analysis_cli_timeout") as timeout_err:
        await invoke_structured(
            timeout_transport,
            prompt="Hi",
            schema=SCHEMA,
            content=None,
            timeout_seconds=0.01,
            maximum_result_bytes=4096,
        )
    assert timeout_err.value.no_model_execution is False
    assert timeout_err.value.outcome_known is False


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "body",
    (
        b"x" * 4097,
        b'{"choices":[]}',
        b'{"error":{"code":429}}',
        b"not json",
        b'{"choices":[{"finish_reason":"length","message":{"content":"{}"}}]}',
    ),
)
async def test_bounded_or_invalid_upstream_output_marks_outcome_known(
    body: bytes,
) -> None:
    transport = OfficialChatTransport(
        engine=AiProviderEngine.OPENAI,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
        api_key="secret",
        timeout_seconds=2,
        maximum_bytes=4096,
        transport=httpx.MockTransport(lambda _: httpx.Response(200, content=body)),
    )
    with pytest.raises(AnalysisCliError) as err:
        await invoke_structured(
            transport,
            prompt="Hi",
            schema=SCHEMA,
            content=None,
            timeout_seconds=2,
            maximum_result_bytes=4096,
        )
    assert err.value.outcome_known or err.value.no_model_execution


@pytest.mark.parametrize(
    ("reason", "second", "enabled"),
    [
        ("length", None, True),
        ("content_filter", None, True),
        ("stop", None, True),
        (None, None, True),
        ("tool_calls", {"id": "call_1"}, True),
        ("tool_calls", {"id": " "}, True),
        ("tool_calls", {"type": "custom"}, True),
        ("tool_calls", {"function": {"name": " ", "arguments": "{}"}}, True),
        ("tool_calls", {"function": {"name": "probe_video", "arguments": {}}}, True),
        ("tool_calls", None, False),
    ],
)
async def test_incomplete_or_ambiguous_tool_batches_never_reach_dispatch(
    reason: str | None, second: dict[str, object] | None, enabled: bool
) -> None:
    call: dict[str, object] = {
        "id": "call_1",
        "type": "function",
        "function": {"name": "probe_video", "arguments": "{}"},
    }
    calls = [call]
    if second is not None:
        # The first call is valid. No tool may see it if the next one is malformed.
        calls.append({**call, "id": "call_2", **second})
    choice = {
        "finish_reason": reason,
        "message": {"role": "assistant", "tool_calls": calls},
    }
    transport = OfficialChatTransport(
        engine=AiProviderEngine.OPENAI,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
        api_key="",
        timeout_seconds=2,
        maximum_bytes=4096,
        transport=httpx.MockTransport(
            lambda _: httpx.Response(200, json={"choices": [choice]})
        ),
    )
    runtime = Mock(spec_set=AnalysisToolRuntime)
    runtime.openai_tools.return_value = (
        [{"type": "function", "function": {"name": "probe_video"}}] if enabled else []
    )
    with pytest.raises(AnalysisCliError, match="^invalid_model_output$") as error:
        await BoundedToolLoop().run(
            model=transport,
            runtime=runtime,
            initial_messages=[{"role": "user", "content": "Inspect video"}],
            schema=SCHEMA,
            timeout_seconds=2,
            maximum_result_bytes=4096,
        )
    assert error.value.outcome_known
    runtime.execute.assert_not_called()


@pytest.mark.asyncio
async def test_cancellation_and_redirect_safety() -> None:
    cancel_event = asyncio.Event()
    cancel_event.set()
    transport = OfficialChatTransport(
        engine=AiProviderEngine.OPENAI,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
        api_key="secret",
        timeout_seconds=2,
        maximum_bytes=4096,
        transport=httpx.MockTransport(
            lambda _: httpx.Response(
                307, headers={"Location": "https://other.example/steal"}
            )
        ),
    )
    with pytest.raises(asyncio.CancelledError):
        await transport.complete_turn(
            messages=[{"role": "user", "content": "Hi"}],
            cancel_event=cancel_event,
        )
    cancel_event.clear()
    with pytest.raises(AnalysisCliError):
        await transport.complete_turn(messages=[{"role": "user", "content": "Hi"}])
