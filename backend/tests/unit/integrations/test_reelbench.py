"""Exercise the pinned local Node CLI without a provider or a media input."""

from pathlib import Path

import pytest
from app.integrations import reelbench
from app.services.analysis_execution.errors import AnalysisArtifactError


async def test_native_tool_ignores_parent_node_options(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("NODE_OPTIONS", "--framefetch-invalid-option")
    output = await reelbench.run_reelbench(tmp_path, "--help")
    assert output.startswith(b"video-shots.mjs")


async def test_native_tool_rejects_truncated_success(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(reelbench, "MAX_NATIVE_BYTES", 8)
    with pytest.raises(AnalysisArtifactError) as exc:
        await reelbench.run_reelbench(tmp_path, "--help")
    assert exc.value.code == "invalid_model_output"
    assert exc.value.outcome_known


async def test_missing_tool_cannot_invoke_model(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(reelbench.shutil, "which", lambda _: None)
    with pytest.raises(AnalysisArtifactError) as exc:
        await reelbench.run_reelbench(tmp_path, "--help")
    assert exc.value.code == "media_dependency_unavailable"
    assert exc.value.no_model_execution
