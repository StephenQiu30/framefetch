from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

import pytest
from app.integrations.ai_api.errors import AnalysisCliError
from app.integrations.ai_api.workspace import _validate_workspace, prepare_job_files
from app.services.analysis.rules.model_schema import analysis_output_schema
from tests.unit.integrations.ai_api.helpers import request


@dataclass(frozen=True, slots=True)
class _PolicyConfig:
    max_workspace_bytes: int = 256 * 1024**2
    max_workspace_files: int = 64
    max_frames: int = 24
    max_image_bytes: int = 20 * 1024**2
    workspace_poll_seconds: float = 0.25


def config() -> _PolicyConfig:
    return _PolicyConfig()


def prepared_workspace(tmp_path: Path) -> Path:
    analysis_request = request(tmp_path)
    schema = analysis_output_schema("zh-CN")
    return prepare_job_files(analysis_request, schema, "controlled prompt").root


@pytest.mark.skipif(not hasattr(os, "mkfifo"), reason="FIFO is POSIX-only")
def test_runtime_fifo_is_allowed_only_in_tmp(tmp_path: Path) -> None:
    root = prepared_workspace(tmp_path)
    os.mkfifo(root / "tmp" / "cli.sock")

    _validate_workspace(root, config())

    os.mkfifo(root / "work" / "untrusted.fifo")
    with pytest.raises(AnalysisCliError, match="analysis_resource_limit"):
        _validate_workspace(root, config())


def test_workspace_rejects_symlinks(tmp_path: Path) -> None:
    root = prepared_workspace(tmp_path)
    (root / "work" / "escape").symlink_to(Path.home())

    with pytest.raises(AnalysisCliError, match="analysis_resource_limit"):
        _validate_workspace(root, config())
