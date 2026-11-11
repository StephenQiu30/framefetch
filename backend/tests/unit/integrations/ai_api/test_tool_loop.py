from __future__ import annotations

import asyncio
import base64
import json
import sys
from pathlib import Path
from typing import Any

import pytest
from app.integrations.ai_api.chat import ChatTurnResponse, ToolCallRequest
from app.integrations.ai_api.errors import AnalysisCliError
from app.integrations.ai_api.tool_loop import BoundedToolLoop
from app.integrations.ai_api.tools import AnalysisToolRuntime
from app.services.analysis.skills.upstream_catalog import RESOURCE_POLICY
from tests.unit.services.analysis.skills.test_upstream_catalog import fixture_catalog


class StubVideoObserver:
    def __init__(self, arguments: object) -> None:
        self.arguments = arguments
        self.calls: list[tuple[str, dict[str, Any]]] = []

    def call(self, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
        self.calls.append((name, arguments))
        if name == "probe_video":
            return {"content": [{"type": "text", "text": '{"duration_ms": 2000}'}]}
        if name in {"inspect_video_overview", "inspect_video_frame"}:
            return {
                "content": [
                    {"type": "text", "text": json.dumps({"tool": name, **arguments})},
                    {
                        "type": "image",
                        "data": base64.b64encode(b"jpeg-bytes").decode("ascii"),
                        "mimeType": "image/jpeg",
                    },
                ]
            }
        return {"isError": True, "content": [{"type": "text", "text": "unknown tool"}]}


class SequenceModel:
    def __init__(
        self,
        turns: list[ChatTurnResponse],
        *,
        structured_mode: str = "json_schema",
    ) -> None:
        self._turns = list(turns)
        self.structured_mode = structured_mode
        self.calls: list[dict[str, Any]] = []

    async def complete_turn(
        self,
        *,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        tool_choice: str | None = None,
        response_schema: dict[str, Any] | None = None,
        timeout_seconds: float | None = None,
        cancel_event: asyncio.Event | None = None,
    ) -> ChatTurnResponse:
        if cancel_event is not None and cancel_event.is_set():
            raise asyncio.CancelledError
        self.calls.append(
            {
                "messages": json.loads(json.dumps(messages)),
                "tools": tools,
                "tool_choice": tool_choice,
                "response_schema": response_schema,
                "timeout_seconds": timeout_seconds,
            }
        )
        return self._turns.pop(0)

    async def complete_structured(
        self,
        *,
        messages: list[dict[str, Any]],
        schema: dict[str, Any],
        timeout_seconds: float | None = None,
        maximum_result_bytes: int | None = None,
        cancel_event: asyncio.Event | None = None,
    ) -> dict[str, Any]:
        raise AssertionError("tool loop tests must exercise complete_turn")


def _prepared_skill_workspace(tmp_path: Path) -> tuple[Path, Any]:
    catalog = fixture_catalog(tmp_path)
    workspace = tmp_path / "job"
    (workspace / "policy").mkdir(parents=True)
    (workspace / "work").mkdir(parents=True)
    (workspace / "input").mkdir(parents=True)
    (workspace / "input" / "video.bin").write_bytes(b"video")
    (workspace / RESOURCE_POLICY).write_text(
        json.dumps({"example": catalog.verify("example").fingerprint}),
        encoding="utf-8",
    )
    return workspace, catalog


def test_tool_runtime_only_exposes_registered_read_only_tools(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workspace, catalog = _prepared_skill_workspace(tmp_path)
    monkeypatch.setattr(
        "app.integrations.ai_api.tools.VideoObserver", StubVideoObserver
    )

    text_runtime = AnalysisToolRuntime(
        workspace=workspace,
        include_video_observer=False,
        skill_catalog=catalog,
    )
    assert [tool["function"]["name"] for tool in text_runtime.openai_tools()] == [
        "read_skill_resource"
    ]

    video_runtime = AnalysisToolRuntime(
        workspace=workspace,
        include_video_observer=True,
        ffmpeg=Path(sys.executable),
        ffprobe=Path(sys.executable),
        duration_ms=2_000,
        max_frames=8,
        max_image_bytes=1024 * 1024,
        skill_catalog=catalog,
    )
    assert [tool["function"]["name"] for tool in video_runtime.openai_tools()] == [
        "probe_video",
        "inspect_video_overview",
        "inspect_video_frame",
        "read_skill_resource",
    ]


@pytest.mark.asyncio
async def test_tool_runtime_executes_skill_resource_and_rejects_disallowed_calls(
    tmp_path: Path,
) -> None:
    workspace, catalog = _prepared_skill_workspace(tmp_path)
    runtime = AnalysisToolRuntime(
        workspace=workspace,
        include_video_observer=False,
        skill_catalog=catalog,
    )

    ok = await runtime.execute(
        ToolCallRequest(
            id="call_1",
            name="read_skill_resource",
            arguments_json=json.dumps(
                {"package_id": "example", "path": "references/full.md"}
            ),
        )
    )
    assert ok.is_error is False
    assert "# Full" in ok.text
    receipt = (workspace / "work" / "skill-resource-receipts.jsonl").read_text()
    assert json.loads(receipt)["package_id"] == "example"

    disallowed = await runtime.execute(
        ToolCallRequest(
            id="call_2",
            name="bash",
            arguments_json='{"command":"cat /etc/passwd"}',
        )
    )
    assert disallowed.is_error is True
    assert "not available" in disallowed.text

    bad_json = await runtime.execute(
        ToolCallRequest(
            id="call_3",
            name="read_skill_resource",
            arguments_json="{bad-json",
        )
    )
    assert bad_json.is_error is True


@pytest.mark.asyncio
async def test_bounded_loop_runs_multi_turn_tools_and_attaches_tool_images(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workspace, catalog = _prepared_skill_workspace(tmp_path)
    monkeypatch.setattr(
        "app.integrations.ai_api.tools.VideoObserver", StubVideoObserver
    )
    runtime = AnalysisToolRuntime(
        workspace=workspace,
        include_video_observer=True,
        ffmpeg=Path(sys.executable),
        ffprobe=Path(sys.executable),
        duration_ms=2_000,
        max_frames=8,
        max_image_bytes=1024 * 1024,
        skill_catalog=catalog,
    )
    schema = {
        "type": "object",
        "properties": {"ok": {"type": "boolean"}},
        "required": ["ok"],
        "additionalProperties": False,
    }
    model = SequenceModel(
        [
            ChatTurnResponse(
                content=None,
                tool_calls=(
                    ToolCallRequest(
                        id="call_probe",
                        name="probe_video",
                        arguments_json="{}",
                    ),
                    ToolCallRequest(
                        id="call_frame",
                        name="inspect_video_frame",
                        arguments_json='{"timestamp_ms": 500}',
                    ),
                ),
                finish_reason="tool_calls",
                raw_message={
                    "role": "assistant",
                    "content": None,
                    "tool_calls": [
                        {
                            "id": "call_probe",
                            "type": "function",
                            "function": {"name": "probe_video", "arguments": "{}"},
                        },
                        {
                            "id": "call_frame",
                            "type": "function",
                            "function": {
                                "name": "inspect_video_frame",
                                "arguments": '{"timestamp_ms": 500}',
                            },
                        },
                    ],
                },
            ),
            ChatTurnResponse(
                content='{"ok": true}',
                tool_calls=(),
                finish_reason="stop",
                raw_message={"role": "assistant", "content": '{"ok": true}'},
            ),
        ]
    )

    result = await BoundedToolLoop(max_steps=4).run(
        model=model,
        runtime=runtime,
        initial_messages=[{"role": "user", "content": "Analyze"}],
        schema=schema,
        timeout_seconds=30.0,
        maximum_result_bytes=1024 * 1024,
    )

    assert result == {"ok": True}
    second_messages = model.calls[1]["messages"]
    assert [msg["role"] for msg in second_messages] == [
        "user",
        "assistant",
        "tool",
        "tool",
        "user",
    ]
    assert second_messages[2]["tool_call_id"] == "call_probe"
    assert second_messages[3]["tool_call_id"] == "call_frame"
    image_parts = second_messages[4]["content"]
    assert image_parts[1]["type"] == "image_url"
    assert image_parts[1]["image_url"]["url"].startswith("data:image/jpeg;base64,")


@pytest.mark.asyncio
async def test_bounded_loop_intercepts_consecutive_duplicate_tool_calls(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workspace, catalog = _prepared_skill_workspace(tmp_path)
    created: list[StubVideoObserver] = []

    def make_observer(arguments: object) -> StubVideoObserver:
        observer = StubVideoObserver(arguments)
        created.append(observer)
        return observer

    monkeypatch.setattr("app.integrations.ai_api.tools.VideoObserver", make_observer)
    runtime = AnalysisToolRuntime(
        workspace=workspace,
        include_video_observer=True,
        ffmpeg=Path(sys.executable),
        ffprobe=Path(sys.executable),
        duration_ms=2_000,
        max_frames=8,
        max_image_bytes=1024 * 1024,
        skill_catalog=catalog,
    )
    schema = {
        "type": "object",
        "properties": {"ok": {"type": "boolean"}},
        "required": ["ok"],
        "additionalProperties": False,
    }
    tc1 = ToolCallRequest("c1", "inspect_video_frame", '{"timestamp_ms": 500}')
    tc2 = ToolCallRequest("c2", "inspect_video_frame", '{  "timestamp_ms" : 500 }')
    model = SequenceModel(
        [
            ChatTurnResponse(
                content=None,
                tool_calls=(tc1,),
                finish_reason="tool_calls",
                raw_message={
                    "role": "assistant",
                    "content": None,
                    "tool_calls": [
                        {
                            "id": "c1",
                            "type": "function",
                            "function": {
                                "name": "inspect_video_frame",
                                "arguments": tc1.arguments_json,
                            },
                        }
                    ],
                },
            ),
            ChatTurnResponse(
                content=None,
                tool_calls=(tc2,),
                finish_reason="tool_calls",
                raw_message={
                    "role": "assistant",
                    "content": None,
                    "tool_calls": [
                        {
                            "id": "c2",
                            "type": "function",
                            "function": {
                                "name": "inspect_video_frame",
                                "arguments": tc2.arguments_json,
                            },
                        }
                    ],
                },
            ),
            ChatTurnResponse(
                content='{"ok": true}',
                tool_calls=(),
                finish_reason="stop",
                raw_message={"role": "assistant", "content": '{"ok": true}'},
            ),
        ]
    )

    result = await BoundedToolLoop(max_steps=4).run(
        model=model,
        runtime=runtime,
        initial_messages=[{"role": "user", "content": "Analyze"}],
        schema=schema,
        timeout_seconds=30.0,
        maximum_result_bytes=1024 * 1024,
    )

    assert result == {"ok": True}
    assert len(created[0].calls) == 1
    third_messages = model.calls[2]["messages"]
    duplicate_tool_msg = [
        msg for msg in third_messages if msg.get("tool_call_id") == "c2"
    ][0]
    assert "duplicate" in duplicate_tool_msg["content"].lower()


@pytest.mark.asyncio
async def test_bounded_loop_fails_on_max_steps_and_cancel_event(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workspace, catalog = _prepared_skill_workspace(tmp_path)
    monkeypatch.setattr(
        "app.integrations.ai_api.tools.VideoObserver", StubVideoObserver
    )
    runtime = AnalysisToolRuntime(
        workspace=workspace,
        include_video_observer=True,
        ffmpeg=Path(sys.executable),
        ffprobe=Path(sys.executable),
        duration_ms=2_000,
        max_frames=8,
        max_image_bytes=1024 * 1024,
        skill_catalog=catalog,
    )
    schema = {"type": "object", "properties": {"ok": {"type": "boolean"}}}

    looping_turns = [
        ChatTurnResponse(
            content=None,
            tool_calls=(
                ToolCallRequest(
                    f"c{i}", "inspect_video_frame", f'{{"timestamp_ms": {i * 100}}}'
                ),
            ),
            finish_reason="tool_calls",
            raw_message={
                "role": "assistant",
                "content": None,
                "tool_calls": [
                    {
                        "id": f"c{i}",
                        "type": "function",
                        "function": {
                            "name": "inspect_video_frame",
                            "arguments": f'{{"timestamp_ms": {i * 100}}}',
                        },
                    }
                ],
            },
        )
        for i in range(4)
    ]
    model = SequenceModel(looping_turns)
    with pytest.raises(AnalysisCliError) as err:
        await BoundedToolLoop(max_steps=2).run(
            model=model,
            runtime=runtime,
            initial_messages=[{"role": "user", "content": "Analyze"}],
            schema=schema,
            timeout_seconds=30.0,
            maximum_result_bytes=1024 * 1024,
        )
    assert err.value.code == "analysis_resource_limit"
    assert err.value.outcome_known is True

    cancel_event = asyncio.Event()
    cancel_event.set()
    with pytest.raises(asyncio.CancelledError):
        await BoundedToolLoop(max_steps=2).run(
            model=SequenceModel([]),
            runtime=runtime,
            initial_messages=[{"role": "user", "content": "Analyze"}],
            schema=schema,
            timeout_seconds=30.0,
            maximum_result_bytes=1024 * 1024,
            cancel_event=cancel_event,
        )


@pytest.mark.asyncio
async def test_bounded_loop_repairs_json_object_schema_mismatch_once(
    tmp_path: Path,
) -> None:
    workspace, catalog = _prepared_skill_workspace(tmp_path)
    runtime = AnalysisToolRuntime(
        workspace=workspace,
        include_video_observer=False,
        skill_catalog=catalog,
    )
    schema = {
        "type": "object",
        "properties": {"ok": {"type": "boolean"}},
        "required": ["ok"],
        "additionalProperties": False,
    }
    model = SequenceModel(
        [
            ChatTurnResponse(
                content='{"wrong": 1}',
                tool_calls=(),
                finish_reason="stop",
                raw_message={"role": "assistant", "content": '{"wrong": 1}'},
            ),
            ChatTurnResponse(
                content='{"ok": true}',
                tool_calls=(),
                finish_reason="stop",
                raw_message={"role": "assistant", "content": '{"ok": true}'},
            ),
        ],
        structured_mode="json_object",
    )

    result = await BoundedToolLoop(max_steps=4).run(
        model=model,
        runtime=runtime,
        initial_messages=[{"role": "user", "content": "Analyze"}],
        schema=schema,
        timeout_seconds=30.0,
        maximum_result_bytes=1024 * 1024,
    )
    assert result == {"ok": True}
    assert model.calls[1]["tools"] is None
