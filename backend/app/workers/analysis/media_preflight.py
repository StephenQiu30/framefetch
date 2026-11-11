from __future__ import annotations

import shutil
import subprocess
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path

from app.integrations.ai_api.errors import AnalysisCliError

CommandRunner = Callable[
    [Sequence[str], Mapping[str, str]], subprocess.CompletedProcess[str]
]


def media_preflight(
    *,
    ffmpeg_binary: str | Path,
    ffprobe_binary: str | Path,
    environment: Mapping[str, str],
    runner: CommandRunner | None = None,
) -> tuple[Path, Path]:
    """Verify container/runtime ffmpeg and ffprobe executables before media analysis."""
    execute = runner or _run
    ffmpeg = _resolve(ffmpeg_binary)
    ffprobe = _resolve(ffprobe_binary)
    _successful(execute, (str(ffmpeg), "-version"), environment)
    _successful(execute, (str(ffprobe), "-version"), environment)
    return ffmpeg, ffprobe


def _resolve(value: str | Path) -> Path:
    candidate = str(value)
    explicit = Path(candidate).expanduser()
    if explicit.is_absolute() and explicit.is_file():
        return explicit.resolve()
    resolved = shutil.which(candidate)
    if resolved is None:
        raise AnalysisCliError("analysis_cli_unavailable")
    path = Path(resolved).resolve()
    if not path.is_file():
        raise AnalysisCliError("analysis_cli_unavailable")
    return path


def _successful(
    execute: CommandRunner,
    argv: Sequence[str],
    environment: Mapping[str, str],
    *,
    failure_code: str = "analysis_cli_unavailable",
) -> str:
    try:
        result = execute(argv, environment)
    except OSError as exc:
        raise AnalysisCliError(failure_code) from exc
    if result.returncode != 0:
        raise AnalysisCliError(failure_code)
    return f"{result.stdout}\n{result.stderr}".strip()


def _run(
    argv: Sequence[str],
    environment: Mapping[str, str],
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        argv,
        check=False,
        capture_output=True,
        text=True,
        timeout=15,
        env=dict(environment),
    )
