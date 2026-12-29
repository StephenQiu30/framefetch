from __future__ import annotations

import asyncio
import inspect
from collections.abc import Awaitable, Callable, Coroutine
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Protocol
from uuid import UUID

from app.services.analysis.models import AnalysisJobSnapshot
from app.services.analysis.rules.result_types import AnalysisResult
from app.services.analysis_execution.errors import AnalysisExecutionError
from app.services.analysis_execution.models import (
    AnalysisArtifactSource,
    AnalysisScreenplaySource,
    AnalysisStepBegin,
    LocalAnalysisArtifact,
    LocalScreenplayArtifact,
    ScreenplayAnalysisRequest,
    ScreenplayAnalysisSynthesisRequest,
    VideoAnalysisRequest,
)


class AnalysisExecutionRepository(Protocol):
    async def claim_run(
        self,
        job_id: UUID,
        run_id: UUID,
        run_no: int,
        owner: str,
        now: datetime,
        lease_for: timedelta,
    ) -> AnalysisJobSnapshot | None: ...

    async def get_job(self, job_id: UUID) -> AnalysisJobSnapshot | None: ...

    async def get_artifact_source(
        self, job: AnalysisJobSnapshot, now: datetime
    ) -> AnalysisArtifactSource: ...

    async def get_screenplay_source(
        self, job: AnalysisJobSnapshot, now: datetime
    ) -> AnalysisScreenplaySource: ...

    async def heartbeat(
        self,
        job_id: UUID,
        worker_id: str,
        attempt: int,
        *,
        stage: str,
        progress: int,
        now: datetime,
        lease_for: timedelta,
    ) -> bool: ...

    async def publish_result(
        self,
        job_id: UUID,
        run_id: UUID,
        worker_id: str,
        expected_version: int,
        result: AnalysisResult,
        provider: str,
        model: str,
        cli_version: str,
        now: datetime,
    ) -> None: ...

    async def complete_failure(
        self,
        job_id: UUID,
        worker_id: str,
        attempt: int,
        *,
        error_code: str,
        error_message: str,
        retryable: bool,
        now: datetime,
        retry_at: datetime | None,
    ) -> AnalysisJobSnapshot: ...

    async def begin_step(
        self,
        run_id: UUID,
        step_key: str,
        input_sha256: str,
        *,
        now: datetime,
        owner: str,
        attempt: int,
    ) -> AnalysisStepBegin: ...

    async def complete_step(
        self,
        run_id: UUID,
        step_key: str,
        payload: object,
        *,
        now: datetime,
        owner: str,
        attempt: int,
    ) -> None: ...

    async def abandon_step(
        self, run_id: UUID, step_key: str, *, now: datetime, owner: str, attempt: int
    ) -> None: ...

    async def fail_step(
        self,
        run_id: UUID,
        step_key: str,
        error_code: str,
        *,
        now: datetime,
        owner: str,
        attempt: int,
    ) -> None: ...

    async def bind_execution(
        self,
        run_id: UUID,
        binding: dict[str, object],
        *,
        owner: str,
        attempt: int,
        now: datetime,
        deadline: datetime,
    ) -> None: ...


class ArtifactLoader(Protocol):
    async def materialize(
        self,
        source: AnalysisArtifactSource,
        *,
        job_id: UUID,
        attempt: int,
    ) -> LocalAnalysisArtifact: ...

    async def cleanup(self, local: LocalAnalysisArtifact) -> None: ...


class ScreenplayArtifactLoader(Protocol):
    async def materialize(
        self,
        source: AnalysisScreenplaySource,
        *,
        job_id: UUID,
        attempt: int,
    ) -> LocalScreenplayArtifact: ...

    async def cleanup(self, local: LocalScreenplayArtifact) -> None: ...


class VideoAnalyzer(Protocol):
    async def analyze(self, request: VideoAnalysisRequest) -> object: ...


class ScreenplayAnalyzer(Protocol):
    async def analyze_screenplay(
        self, request: ScreenplayAnalysisRequest
    ) -> object: ...

    async def synthesize_screenplay_analysis(
        self, request: ScreenplayAnalysisSynthesisRequest
    ) -> object: ...


@dataclass(frozen=True, slots=True)
class AnalyzerSelection:
    analyzer: VideoAnalyzer
    provider: str
    model: str
    cli_version: str
    binding_sha256: str = ""
    supports_vision: bool = True


class AnalyzerResolver(Protocol):
    async def resolve(self) -> AnalyzerSelection: ...


@dataclass(frozen=True, slots=True)
class ScreenplayAnalyzerSelection:
    analyzer: ScreenplayAnalyzer
    provider: str
    model: str
    cli_version: str
    binding_sha256: str = ""
    supports_vision: bool = True


class ScreenplayAnalyzerResolver(Protocol):
    async def resolve_screenplay(self) -> ScreenplayAnalyzerSelection: ...


def require_vision_capability(selection: AnalyzerSelection) -> None:
    if not selection.supports_vision:
        raise AnalysisExecutionError(
            "analysis_cli_unsupported", no_model_execution=True
        )


def _accepts_kwarg(operation: Callable[..., object], name: str) -> bool:
    try:
        parameters = inspect.signature(operation).parameters.values()
    except (TypeError, ValueError):
        return False
    return any(
        parameter.name == name or parameter.kind is inspect.Parameter.VAR_KEYWORD
        for parameter in parameters
    )


async def call_analyzer(
    operation: Callable[..., Awaitable[object]],
    request: object,
    *,
    cancel_event: asyncio.Event | None = None,
) -> object:
    if cancel_event is not None and _accepts_kwarg(operation, "cancel_event"):
        return await operation(request, cancel_event=cancel_event)
    return await operation(request)


type Clock = Callable[[], datetime]
type AsyncOperation[ResultT] = Callable[[], Coroutine[Any, Any, ResultT]]


class NativeVideoTool(Protocol):
    async def __call__(self, directory: Path, *arguments: str) -> bytes: ...


class NativeReportObject(Protocol):
    @property
    def size_bytes(self) -> int: ...

    @property
    def sha256(self) -> str | None: ...


class NativeReportStorage(Protocol):
    @property
    def bucket(self) -> str: ...

    async def stat(self, object_key: str) -> NativeReportObject | None: ...

    async def upload_bytes(
        self, object_key: str, content: bytes, content_type: str, sha256: str
    ) -> int: ...
