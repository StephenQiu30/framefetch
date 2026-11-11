"""Unified official API analyzer across video, screenplay, and content tasks."""

from __future__ import annotations

import asyncio
import base64
import json
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from app.integrations.ai_api.client import (
    StructuredModel,
    invoke_structured,
)
from app.integrations.ai_api.config import ApiAdapterConfig
from app.integrations.ai_api.prompt import analysis_prompt
from app.integrations.ai_api.screenplay_prompt import (
    screenplay_analysis_prompt,
    screenplay_analysis_synthesis_prompt,
)
from app.integrations.ai_api.screenplay_schema import (
    screenplay_analysis_output_schema,
    screenplay_analysis_summary_output_schema,
)
from app.integrations.ai_api.screenplay_workspace import (
    prepare_screenplay_call_files,
    prepare_screenplay_job_files,
)
from app.integrations.ai_api.tool_loop import BoundedToolLoop
from app.integrations.ai_api.tools import AnalysisToolRuntime
from app.integrations.ai_api.workspace import (
    JobFiles,
    prepare_job_files,
    run_with_workspace_policy,
)
from app.services.analysis.rules.model_schema import analysis_output_schema
from app.services.analysis.skills.upstream_catalog import UpstreamCatalog
from app.services.analysis_execution.content_models import ContentModelRequest
from app.services.analysis_execution.models import (
    ScreenplayAnalysisRequest,
    ScreenplayAnalysisSynthesisRequest,
    VideoAnalysisRequest,
)

_IMAGE_MIME_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}


class ApiAnalyzer:
    supports_skill_images = True

    def __init__(
        self,
        config: ApiAdapterConfig,
        *,
        model: StructuredModel,
        skill_catalog: UpstreamCatalog | None = None,
    ) -> None:
        self._config = config
        self._model = model
        self._skill_catalog = skill_catalog

    async def generate_content(
        self,
        request: ContentModelRequest,
        *,
        cancel_event: asyncio.Event | None = None,
    ) -> object:
        if cancel_event is not None and cancel_event.is_set():
            raise asyncio.CancelledError
        schema = json.loads(request.schema_json)
        content: list[dict[str, Any]] | None = None
        if request.image_paths:
            if len(request.image_paths) > 12:
                raise ValueError("Skill image limit")
            parts: list[dict[str, Any]] = [{"type": "text", "text": request.prompt}]
            for path in request.image_paths:
                _validate_attached_image(
                    path,
                    workspace=request.workspace,
                    max_bytes=self._config.max_image_bytes,
                )
                parts.append(
                    {"type": "image_url", "image_url": {"url": _image_data_url(path)}}
                )
            content = parts
        return await invoke_structured(
            self._model,
            prompt=request.prompt,
            schema=schema,
            content=content,
            timeout_seconds=self._config.timeout_seconds,
            maximum_result_bytes=self._config.max_stdout_bytes,
            cancel_event=cancel_event,
        )

    async def analyze(
        self,
        request: VideoAnalysisRequest,
        *,
        cancel_event: asyncio.Event | None = None,
    ) -> object:
        if cancel_event is not None and cancel_event.is_set():
            raise asyncio.CancelledError
        schema = (
            json.loads(request.schema_json)
            if request.schema_json
            else analysis_output_schema(
                request.output_language, request.result_contract
            )
        )
        provided_frames = bool(request.image_paths)
        prompt = analysis_prompt(
            request,
            ffmpeg=str(self._config.ffmpeg),
            ffprobe=str(self._config.ffprobe),
            video_observer=not provided_frames,
            provided_frames=provided_frames,
        )
        files = prepare_job_files(request, schema, prompt)
        initial_content: list[dict[str, Any]] = [{"type": "text", "text": prompt}]
        if provided_frames:
            initial_content = _attached_images_content(
                prompt,
                request.image_paths,
                max_bytes=self._config.max_image_bytes,
            )
        return await self._run_with_tools(
            files=files,
            initial_content=initial_content,
            schema=schema,
            include_video_observer=not provided_frames,
            duration_ms=request.duration_ms,
            cancel_event=cancel_event,
        )

    async def analyze_screenplay(
        self,
        request: ScreenplayAnalysisRequest,
        *,
        cancel_event: asyncio.Event | None = None,
    ) -> object:
        if cancel_event is not None and cancel_event.is_set():
            raise asyncio.CancelledError
        schema = screenplay_analysis_output_schema(
            request.output_language, request.source_scene_ids
        )
        prompt = screenplay_analysis_prompt(request)
        files = prepare_screenplay_job_files(request, schema, prompt)
        return await self._run_with_tools(
            files=files,
            initial_content=prompt,
            schema=schema,
            include_video_observer=False,
            cancel_event=cancel_event,
        )

    async def synthesize_screenplay_analysis(
        self,
        request: ScreenplayAnalysisSynthesisRequest,
        *,
        cancel_event: asyncio.Event | None = None,
    ) -> object:
        if cancel_event is not None and cancel_event.is_set():
            raise asyncio.CancelledError
        schema = screenplay_analysis_summary_output_schema(request.output_language)
        prompt = screenplay_analysis_synthesis_prompt(request)
        files = prepare_screenplay_call_files(
            workspace=request.workspace,
            screenplay=request.screenplay,
            schema=schema,
            prompt=prompt,
            skill_instructions=request.skill_instructions,
            manifest={
                "call": "screenplay-analysis-synthesis",
                "source_language": request.source_language,
                "source_scene_ids": list(request.source_scene_ids),
            },
        )
        return await self._run_with_tools(
            files=files,
            initial_content=prompt,
            schema=schema,
            include_video_observer=False,
            cancel_event=cancel_event,
        )

    async def _run_with_tools(
        self,
        *,
        files: JobFiles,
        initial_content: str | list[dict[str, Any]],
        schema: dict[str, Any],
        include_video_observer: bool,
        duration_ms: int | None = None,
        cancel_event: asyncio.Event | None = None,
    ) -> dict[str, Any]:
        runtime = AnalysisToolRuntime(
            workspace=files.root,
            include_video_observer=include_video_observer,
            ffmpeg=self._config.ffmpeg,
            ffprobe=self._config.ffprobe,
            duration_ms=duration_ms,
            max_frames=self._config.max_frames,
            max_image_bytes=self._config.max_image_bytes,
            skill_catalog=self._skill_catalog,
        )
        loop = BoundedToolLoop(max_steps=self._config.max_tool_steps)
        operation = loop.run(
            model=self._model,
            runtime=runtime,
            initial_messages=[{"role": "user", "content": initial_content}],
            schema=schema,
            timeout_seconds=self._config.timeout_seconds,
            maximum_result_bytes=self._config.max_stdout_bytes,
            cancel_event=cancel_event,
        )
        return await run_with_workspace_policy(
            operation, root=files.root, config=self._config
        )


def _validate_attached_image(
    path: Path,
    *,
    workspace: Path,
    max_bytes: int,
) -> None:
    if (
        path.is_symlink()
        or not path.resolve().is_relative_to(workspace.resolve())
        or path.stat().st_size > max_bytes
    ):
        raise ValueError("invalid Skill frame")


def _image_data_url(path: Path) -> str:
    mime = _IMAGE_MIME_TYPES.get(path.suffix.lower(), "image/jpeg")
    encoded = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{mime};base64,{encoded}"


def _attached_images_content(
    prompt: str,
    image_paths: Sequence[Path],
    *,
    max_bytes: int,
) -> list[dict[str, Any]]:
    content: list[dict[str, Any]] = [{"type": "text", "text": prompt}]
    for index, path in enumerate(image_paths, start=1):
        if path.is_symlink() or path.stat().st_size > max_bytes:
            raise ValueError("invalid Skill frame")
        content.extend(
            (
                {"type": "text", "text": f"图 {index}"},
                {"type": "image_url", "image_url": {"url": _image_data_url(path)}},
            )
        )
    return content
