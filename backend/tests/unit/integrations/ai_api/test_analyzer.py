from __future__ import annotations

import asyncio
import hashlib
import json
import sys
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest
from app.integrations.ai_api.analyzer import ApiAnalyzer
from app.integrations.ai_api.chat import ChatTurnResponse, ToolCallRequest
from app.integrations.ai_api.config import ApiAdapterConfig
from app.services.analysis.rules.enums import AnalysisInputKind
from app.services.analysis.skills.registry import BUILTIN_ANALYSIS_SKILLS
from app.services.analysis_execution.content_models import ContentModelRequest
from tests.unit.integrations.ai_api.helpers import (
    request,
    screenplay_request,
    screenplay_synthesis_request,
)
from tests.unit.workers.analysis.fixtures import valid_screenplay_mapping


class FakeChatModel:
    def __init__(self, turns: list[ChatTurnResponse] | None = None) -> None:
        self.structured_mode = "json_schema"
        self.turns = list(
            turns
            or [
                ChatTurnResponse(
                    content='{"controlled": true}',
                    tool_calls=(),
                    finish_reason="stop",
                    raw_message={
                        "role": "assistant",
                        "content": '{"controlled": true}',
                    },
                )
            ]
        )
        self.turn_calls: list[dict[str, Any]] = []
        self.structured_calls: list[dict[str, Any]] = []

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
        self.turn_calls.append(
            {
                "messages": json.loads(json.dumps(messages)),
                "tools": tools,
                "tool_choice": tool_choice,
                "response_schema": response_schema,
                "timeout_seconds": timeout_seconds,
            }
        )
        return self.turns.pop(0)

    async def complete_structured(
        self,
        *,
        messages: list[dict[str, Any]],
        schema: dict[str, Any],
        timeout_seconds: float | None = None,
        maximum_result_bytes: int | None = None,
        cancel_event: asyncio.Event | None = None,
    ) -> dict[str, Any]:
        if cancel_event is not None and cancel_event.is_set():
            raise asyncio.CancelledError
        self.structured_calls.append(
            {
                "messages": json.loads(json.dumps(messages)),
                "schema": schema,
                "timeout_seconds": timeout_seconds,
                "maximum_result_bytes": maximum_result_bytes,
            }
        )
        return {"controlled": True}


def config() -> ApiAdapterConfig:
    executable = Path(sys.executable)
    return ApiAdapterConfig(
        model="deepseek-chat",
        base_url="https://api.deepseek.com",
        ffmpeg=executable,
        ffprobe=executable,
        timeout_seconds=30,
        max_stdout_bytes=1024 * 1024,
        max_stderr_bytes=1024,
        max_workspace_bytes=10 * 1024 * 1024,
        max_workspace_files=32,
        max_frames=8,
        max_image_bytes=1024 * 1024,
        workspace_poll_seconds=0.01,
        terminate_grace_seconds=1,
        max_tool_steps=8,
    )


@pytest.mark.asyncio
async def test_video_analysis_runs_bounded_tool_loop_with_upstream_skill_resources(
    tmp_path: Path,
) -> None:
    skill = BUILTIN_ANALYSIS_SKILLS.get("video-to-article", AnalysisInputKind.VIDEO)
    assert skill is not None
    req = replace(
        request(tmp_path),
        skill_id=skill.id,
        skill_instructions=skill.instructions,
    )
    schema = {"type": "object", "properties": {"controlled": {"type": "boolean"}}}
    req = replace(req, schema_json=json.dumps(schema))

    model = FakeChatModel(
        [
            ChatTurnResponse(
                content=None,
                tool_calls=(
                    ToolCallRequest(
                        id="call_skill",
                        name="read_skill_resource",
                        arguments_json=json.dumps(
                            {
                                "package_id": "drama",
                                "path": "skills/short-drama-review/SKILL.md",
                            }
                        ),
                    ),
                ),
                finish_reason="tool_calls",
                raw_message={
                    "role": "assistant",
                    "content": None,
                    "tool_calls": [
                        {
                            "id": "call_skill",
                            "type": "function",
                            "function": {
                                "name": "read_skill_resource",
                                "arguments": json.dumps(
                                    {
                                        "package_id": "drama",
                                        "path": "skills/short-drama-review/SKILL.md",
                                    }
                                ),
                            },
                        }
                    ],
                },
            ),
            ChatTurnResponse(
                content='{"controlled": true}',
                tool_calls=(),
                finish_reason="stop",
                raw_message={"role": "assistant", "content": '{"controlled": true}'},
            ),
        ]
    )
    analyzer = ApiAnalyzer(config(), model=model)

    result = await analyzer.analyze(req)

    assert result == {"controlled": True}
    tool_names = [tool["function"]["name"] for tool in model.turn_calls[0]["tools"]]
    assert tool_names == [
        "probe_video",
        "inspect_video_overview",
        "inspect_video_frame",
        "read_skill_resource",
    ]
    user_text = model.turn_calls[0]["messages"][0]["content"][0]["text"]
    assert "不得调用工具" not in user_text
    assert "probe_video" in user_text
    assert (req.workspace / "work" / "skill-resource-receipts.jsonl").is_file()


@pytest.mark.asyncio
async def test_video_analysis_with_provided_sheets_keeps_read_skill_resource_tool(
    tmp_path: Path,
) -> None:
    skill = BUILTIN_ANALYSIS_SKILLS.get("video-shots", AnalysisInputKind.VIDEO)
    assert skill is not None
    base = request(tmp_path)
    sheets = base.workspace / "work" / "sheets"
    sheets.mkdir(parents=True)
    sheet_a = sheets / "sheet-a01.jpg"
    sheet_a.write_bytes(b"sheet-bytes")
    schema = {"type": "object", "properties": {"controlled": {"type": "boolean"}}}
    req = replace(
        base,
        skill_id=skill.id,
        skill_instructions=skill.instructions,
        image_paths=(sheet_a,),
        image_digests=(hashlib.sha256(b"sheet-bytes").hexdigest(),),
        schema_json=json.dumps(schema),
    )
    model = FakeChatModel()
    analyzer = ApiAnalyzer(config(), model=model)

    result = await analyzer.analyze(req)

    assert result == {"controlled": True}
    tool_names = [tool["function"]["name"] for tool in model.turn_calls[0]["tools"]]
    assert tool_names == ["read_skill_resource"]
    content = model.turn_calls[0]["messages"][0]["content"]
    assert any(
        part.get("type") == "image_url"
        and part["image_url"]["url"].startswith("data:image/jpeg;base64,")
        for part in content
    )


@pytest.mark.asyncio
async def test_screenplay_operations_support_upstream_skill_resources(
    tmp_path: Path,
) -> None:
    skill = BUILTIN_ANALYSIS_SKILLS.get(
        "screenplay-analysis", AnalysisInputKind.SCREENPLAY
    )
    assert skill is not None
    req = replace(
        screenplay_request(tmp_path),
        skill_id=skill.id,
        skill_instructions=skill.instructions,
    )
    synth_workspace = tmp_path / "synth-job"
    synth_base = screenplay_synthesis_request(synth_workspace)
    synth_req = replace(
        synth_base,
        skill_id=skill.id,
        skill_instructions=skill.instructions,
    )
    screenplay_payload = json.dumps(valid_screenplay_mapping(), ensure_ascii=False)
    synthesis_payload = json.dumps(
        {
            key: value
            for key, value in valid_screenplay_mapping().items()
            if key != "scenes"
        },
        ensure_ascii=False,
    )
    model = FakeChatModel(
        [
            ChatTurnResponse(
                content=None,
                tool_calls=(
                    ToolCallRequest(
                        id="call_drama",
                        name="read_skill_resource",
                        arguments_json=json.dumps(
                            {
                                "package_id": "screenwriting",
                                "path": (
                                    "plugins/screenwriting/skills/"
                                    "chekhov-dramaturgy/SKILL.md"
                                ),
                            }
                        ),
                    ),
                ),
                finish_reason="tool_calls",
                raw_message={
                    "role": "assistant",
                    "content": None,
                    "tool_calls": [
                        {
                            "id": "call_drama",
                            "type": "function",
                            "function": {
                                "name": "read_skill_resource",
                                "arguments": json.dumps(
                                    {
                                        "package_id": "screenwriting",
                                        "path": (
                                            "plugins/screenwriting/skills/"
                                            "chekhov-dramaturgy/SKILL.md"
                                        ),
                                    }
                                ),
                            },
                        }
                    ],
                },
            ),
            ChatTurnResponse(
                content=screenplay_payload,
                tool_calls=(),
                finish_reason="stop",
                raw_message={"role": "assistant", "content": screenplay_payload},
            ),
            ChatTurnResponse(
                content=synthesis_payload,
                tool_calls=(),
                finish_reason="stop",
                raw_message={"role": "assistant", "content": synthesis_payload},
            ),
        ]
    )
    analyzer = ApiAnalyzer(config(), model=model)

    first = await analyzer.analyze_screenplay(req)
    second = await analyzer.synthesize_screenplay_analysis(synth_req)

    assert first == valid_screenplay_mapping()
    assert second == {
        key: value
        for key, value in valid_screenplay_mapping().items()
        if key != "scenes"
    }
    assert (req.workspace / "work" / "skill-resource-receipts.jsonl").is_file()
    assert [t["function"]["name"] for t in model.turn_calls[0]["tools"]] == [
        "read_skill_resource"
    ]
    assert all(call["response_schema"] is not None for call in model.turn_calls)
    assert "read_skill_resource" in model.turn_calls[0]["messages"][0]["content"]


@pytest.mark.asyncio
async def test_generate_content_sends_images_and_respects_cancel_event(
    tmp_path: Path,
) -> None:
    workspace = tmp_path / "org"
    workspace.mkdir()
    image = workspace / "frame.png"
    image.write_bytes(b"png-bytes")
    req = ContentModelRequest(
        workspace=workspace,
        prompt="Organize document",
        schema_json='{"type":"object","properties":{"controlled":{"type":"boolean"}}}',
        provider_binding_sha256="a" * 64,
        stage="document-organization",
        image_paths=(image,),
    )
    model = FakeChatModel()
    analyzer = ApiAnalyzer(config(), model=model)

    result = await analyzer.generate_content(req)
    assert result == {"controlled": True}
    msg = model.structured_calls[0]["messages"][0]
    assert msg["content"][1]["image_url"]["url"].startswith("data:image/png;base64,")

    cancel_event = asyncio.Event()
    cancel_event.set()
    with pytest.raises(asyncio.CancelledError):
        await analyzer.generate_content(req, cancel_event=cancel_event)
