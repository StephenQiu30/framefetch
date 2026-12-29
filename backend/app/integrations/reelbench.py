"""Run the pinned video-shots CLI in the task workspace."""

from __future__ import annotations

import shutil
from pathlib import Path

from app.integrations.process import ProcessSupervisor
from app.services.analysis.skills.upstream_catalog import UPSTREAM_ROOT
from app.services.analysis_execution.errors import AnalysisArtifactError
from app.services.analysis_execution.native_video import MAX_NATIVE_BYTES

SCRIPT = UPSTREAM_ROOT / "reelbench/skills/video-shots/scripts/video-shots.mjs"


async def run_reelbench(directory: Path, *arguments: str) -> bytes:
    node = shutil.which("node")
    if node is None:
        raise AnalysisArtifactError(
            "media_dependency_unavailable", no_model_execution=True
        )
    result = await ProcessSupervisor(stdout_limit_bytes=MAX_NATIVE_BYTES).run(
        (node, str(SCRIPT), *arguments), cwd=directory, timeout_seconds=600
    )
    if result.returncode != 0 or result.stdout_truncated:
        raise AnalysisArtifactError("invalid_model_output", outcome_known=True)
    return result.stdout
