from __future__ import annotations

import json
from pathlib import Path

from app.services.analysis_execution.models import (
    ScreenplayAnalysisRequest,
    ScreenplayAnalysisSynthesisRequest,
    VideoAnalysisRequest,
)
from tests.unit.workers.analysis.fixtures import valid_screenplay_mapping


def request(tmp_path: Path) -> VideoAnalysisRequest:
    workspace = tmp_path / "job"
    artifact = workspace / "input" / "video.bin"
    artifact.parent.mkdir(parents=True)
    artifact.write_bytes(b"controlled-video")
    return VideoAnalysisRequest(
        artifact=artifact,
        workspace=workspace,
        duration_ms=2_000,
        size_bytes=artifact.stat().st_size,
        container="mp4",
        output_language="zh-CN",
        skill_id="director-breakdown",
        skill_instructions="按 Cut 逐镜头完成导演拉片分析。",
    )


def screenplay_request(tmp_path: Path) -> ScreenplayAnalysisRequest:
    workspace = tmp_path / "screenplay-job"
    screenplay = workspace / "input" / "screenplay.md"
    screenplay.parent.mkdir(parents=True, exist_ok=True)
    text = "INT. EDITING ROOM - NIGHT\n\n林舟发现结局素材消失了。\n"
    screenplay.write_text(text, encoding="utf-8")
    return ScreenplayAnalysisRequest(
        screenplay=screenplay,
        workspace=workspace,
        screenplay_text=text,
        source_scene_ids=("scene-1",),
        source_language="mixed",
        output_language="zh-CN",
        skill_id="screenplay-analysis",
        skill_instructions="分析结构、人物、场景和对白，并引用原文场景。",
    )


def screenplay_synthesis_request(
    tmp_path: Path,
) -> ScreenplayAnalysisSynthesisRequest:
    source = screenplay_request(tmp_path)
    return ScreenplayAnalysisSynthesisRequest(
        screenplay=source.screenplay,
        workspace=source.workspace,
        chunk_results_json=json.dumps(
            {"chunks": [valid_screenplay_mapping()]}, ensure_ascii=False
        ),
        source_scene_ids=source.source_scene_ids,
        source_language=source.source_language,
        output_language=source.output_language,
        skill_id=source.skill_id,
        skill_instructions=source.skill_instructions,
    )
