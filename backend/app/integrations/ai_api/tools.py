"""In-process read-only tool runtime for official AI Chat Completions loops."""

from __future__ import annotations

import asyncio
import json
from collections.abc import Callable
from copy import deepcopy
from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast

from app.integrations.ai_api.chat import ToolCallRequest
from app.integrations.ai_api.errors import AnalysisCliError
from app.integrations.ai_api.media_observer import VideoObserver
from app.integrations.ai_api.media_tools import TOOLS as VIDEO_OBSERVER_TOOLS
from app.integrations.ai_api.skill_resources import TOOL as SKILL_RESOURCE_TOOL
from app.integrations.ai_api.skill_resources import SkillResources
from app.services.analysis.skills.upstream_catalog import (
    RESOURCE_POLICY,
    UpstreamCatalog,
)


@dataclass(frozen=True, slots=True)
class ExecutedToolResult:
    tool_call_id: str
    tool_name: str
    text: str
    image_data_urls: tuple[tuple[str, str], ...] = ()
    is_error: bool = False


class AnalysisToolRuntime:
    """Bounded read-only registry bridging SkillResources and VideoObserver tools."""

    def __init__(
        self,
        *,
        workspace: Path,
        include_video_observer: bool = False,
        ffmpeg: Path | None = None,
        ffprobe: Path | None = None,
        duration_ms: int | None = None,
        max_frames: int = 24,
        max_image_bytes: int = 20 * 1024**2,
        skill_catalog: UpstreamCatalog | None = None,
    ) -> None:
        try:
            root = workspace.resolve(strict=True)
        except OSError as exc:
            raise AnalysisCliError(
                "invalid_analysis_workspace", no_model_execution=True
            ) from exc
        self._handlers: dict[str, Callable[[str, dict[str, Any]], dict[str, Any]]] = {}
        self._tool_specs: list[dict[str, Any]] = []

        if include_video_observer:
            if ffmpeg is None or ffprobe is None or duration_ms is None:
                raise ValueError(
                    "video observer runtime requires ffmpeg, ffprobe and duration_ms"
                )
            observer = VideoObserver(
                SimpleNamespace(
                    workspace=root,
                    ffmpeg=str(ffmpeg),
                    ffprobe=str(ffprobe),
                    duration_ms=duration_ms,
                    maximum_images=max_frames,
                    maximum_image_bytes=max_image_bytes,
                )
            )
            for raw_spec in VIDEO_OBSERVER_TOOLS:
                spec = cast(dict[str, Any], raw_spec)
                name = str(spec["name"])
                self._handlers[name] = observer.call
                self._tool_specs.append(_openai_function_tool(spec))

        policy_path = root / RESOURCE_POLICY
        if policy_path.is_file():
            try:
                resources = SkillResources(root, catalog=skill_catalog)
            except (OSError, ValueError) as exc:
                raise AnalysisCliError(
                    "artifact_integrity_failed", no_model_execution=True
                ) from exc
            skill_spec = cast(dict[str, Any], SKILL_RESOURCE_TOOL)
            skill_name = str(skill_spec["name"])
            self._handlers[skill_name] = resources.call
            self._tool_specs.append(_openai_function_tool(skill_spec))

    def openai_tools(self) -> list[dict[str, Any]]:
        return deepcopy(self._tool_specs)

    def has_tools(self) -> bool:
        return bool(self._tool_specs)

    async def execute(self, call: ToolCallRequest) -> ExecutedToolResult:
        handler = self._handlers.get(call.name)
        if handler is None:
            return ExecutedToolResult(
                tool_call_id=call.id,
                tool_name=call.name,
                text=f"Error: tool '{call.name}' is not available in this session.",
                is_error=True,
            )
        arguments, error = _parse_tool_arguments(call.arguments_json)
        if arguments is None:
            return ExecutedToolResult(
                tool_call_id=call.id,
                tool_name=call.name,
                text=f"Error: {error}",
                is_error=True,
            )
        raw = await asyncio.to_thread(handler, call.name, arguments)
        return _normalize_mcp_result(call, raw)


def _openai_function_tool(spec: dict[str, Any]) -> dict[str, Any]:
    return {
        "type": "function",
        "function": {
            "name": str(spec["name"]),
            "description": str(spec["description"]),
            "parameters": deepcopy(spec["inputSchema"]),
        },
    }


def _parse_tool_arguments(raw_json: str) -> tuple[dict[str, Any] | None, str | None]:
    raw = raw_json.strip() or "{}"
    try:
        parsed = json.loads(raw)
    except ValueError as exc:
        return None, f"tool arguments must be valid JSON: {exc}"
    if not isinstance(parsed, dict):
        return None, "tool arguments must decode to a JSON object"
    return {str(key): value for key, value in parsed.items()}, None


def _normalize_mcp_result(
    call: ToolCallRequest,
    raw: dict[str, Any],
) -> ExecutedToolResult:
    texts: list[str] = []
    images: list[tuple[str, str]] = []
    content = raw.get("content")
    if isinstance(content, list):
        for item in content:
            if not isinstance(item, dict):
                continue
            kind = item.get("type")
            if kind == "text" and isinstance(item.get("text"), str):
                texts.append(item["text"])
            elif kind == "image" and isinstance(item.get("data"), str):
                mime = str(item.get("mimeType") or "image/jpeg")
                images.append((call.name, f"data:{mime};base64,{item['data']}"))
    if images and not texts:
        texts.append(f"{call.name} produced {len(images)} image observation(s).")
    return ExecutedToolResult(
        tool_call_id=call.id,
        tool_name=call.name,
        text="\n".join(texts),
        image_data_urls=tuple(images),
        is_error=bool(raw.get("isError", False)),
    )
