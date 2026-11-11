from __future__ import annotations

import subprocess
from collections.abc import Mapping, Sequence
from pathlib import Path

import pytest
from app.integrations.ai_api.errors import AnalysisCliError
from app.workers.analysis.media_preflight import media_preflight


def _executable(tmp_path: Path, name: str) -> Path:
    path = tmp_path / name
    path.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
    path.chmod(0o700)
    return path


def test_media_preflight_resolves_and_probes_ffmpeg_and_ffprobe(
    tmp_path: Path,
) -> None:
    ffmpeg = _executable(tmp_path, "ffmpeg")
    ffprobe = _executable(tmp_path, "ffprobe")
    seen: list[tuple[str, ...]] = []

    def runner(
        argv: Sequence[str], environment: Mapping[str, str]
    ) -> subprocess.CompletedProcess[str]:
        del environment
        seen.append(tuple(argv))
        return subprocess.CompletedProcess(argv, 0, "ffmpeg version 7.0", "")

    resolved_ffmpeg, resolved_ffprobe = media_preflight(
        ffmpeg_binary=ffmpeg,
        ffprobe_binary=ffprobe,
        environment={"PATH": str(tmp_path)},
        runner=runner,
    )

    assert resolved_ffmpeg == ffmpeg.resolve()
    assert resolved_ffprobe == ffprobe.resolve()
    assert seen == [
        (str(ffmpeg.resolve()), "-version"),
        (str(ffprobe.resolve()), "-version"),
    ]


def test_media_preflight_raises_unavailable_when_probe_fails(tmp_path: Path) -> None:
    media = _executable(tmp_path, "ffmpeg")

    def failing_runner(
        argv: Sequence[str], environment: Mapping[str, str]
    ) -> subprocess.CompletedProcess[str]:
        del environment
        return subprocess.CompletedProcess(argv, 1, "", "broken binary")

    with pytest.raises(AnalysisCliError, match="analysis_cli_unavailable"):
        media_preflight(
            ffmpeg_binary=media,
            ffprobe_binary=media,
            environment={},
            runner=failing_runner,
        )


def test_media_preflight_raises_unavailable_when_binary_missing(tmp_path: Path) -> None:
    with pytest.raises(AnalysisCliError, match="analysis_cli_unavailable"):
        media_preflight(
            ffmpeg_binary=tmp_path / "missing-ffmpeg",
            ffprobe_binary=tmp_path / "missing-ffprobe",
            environment={},
        )
