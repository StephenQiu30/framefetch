"""Serve one bounded, private analysis command for the native Agent."""

from __future__ import annotations

import asyncio
import json
import sys
from dataclasses import dataclass
from uuid import UUID

from app.core.config import Settings, get_settings_for_role
from app.core.db import create_engine, create_session_factory
from app.core.security.ai_provider_cipher import provider_cipher
from app.core.supervision import install_signal_handlers
from app.integrations.messaging.envelope import EventEnvelope
from app.integrations.object_storage import MinioObjectStorage
from app.integrations.reelbench import run_reelbench
from app.repositories.ai_provider_repository import SqlAlchemyAiProviderRepository
from app.repositories.analysis.execution import AnalysisExecutionPersistence
from app.repositories.analysis.repository import SqlAlchemyAnalysisRepository
from app.repositories.analysis.worker_registry import ANALYSIS_MESSAGE_SCHEMA_VERSION
from app.repositories.downloads.repository import SqlAlchemyDownloadRepository
from app.services.analysis_execution.document_organization import (
    DocumentOrganizationExecutor,
)
from app.services.analysis_execution.screenplay_executor import (
    ScreenplayAnalysisExecutor,
)
from app.services.analysis_execution.video_executor import VideoAnalysisExecutor
from app.services.analysis_execution.video_observations import (
    configure_video_observation_logging,
)
from app.workers.analysis.artifacts import LocalAnalysisArtifactLoader
from app.workers.analysis.command import SkillCommand
from app.workers.analysis.providers import ConfiguredAnalyzerResolver
from app.workers.analysis.screenplay_artifacts import LocalScreenplayArtifactLoader
from app.workers.analysis.screenplay_providers import (
    ConfiguredScreenplayAnalyzerResolver,
)
from app.workers.analysis.skill_activities import ClaimedSkillExecutor, SkillActivities
from app.workers.analysis.utilities import utc_now
from sqlalchemy.ext.asyncio import AsyncEngine


@dataclass(slots=True)
class AnalysisWorkerRuntime:
    skills: SkillActivities
    loader: LocalAnalysisArtifactLoader
    screenplay_loader: LocalScreenplayArtifactLoader
    engine: AsyncEngine


def build_runtime(settings: Settings) -> AnalysisWorkerRuntime:
    cipher = provider_cipher(settings.ai_provider_encryption_key)
    if not settings.analysis_enabled or cipher is None:
        raise ValueError("analysis is not configured")
    engine = create_engine(settings.database_url)
    sessions = create_session_factory(engine)
    resolver = ConfiguredAnalyzerResolver(
        settings,
        SqlAlchemyAiProviderRepository(sessions),
        cipher,
    )
    storage = MinioObjectStorage(settings)
    loader = LocalAnalysisArtifactLoader(
        storage,
        workspace_root=settings.analysis_workspace_root,
        bucket=settings.minio_bucket,
        max_source_bytes=settings.max_file_size_bytes,
    )
    repository = SqlAlchemyAnalysisRepository(sessions)
    persistence = AnalysisExecutionPersistence(
        repository, SqlAlchemyDownloadRepository(sessions, bucket=settings.minio_bucket)
    )
    screenplay_loader = LocalScreenplayArtifactLoader(
        storage,
        workspace_root=settings.analysis_workspace_root,
        bucket=settings.minio_bucket,
        max_source_bytes=settings.analysis_max_screenplay_bytes,
    )
    video = VideoAnalysisExecutor(
        repository=persistence,
        loader=loader,
        resolver=resolver,
        clock=utc_now,
        storage=storage,
        run_native=run_reelbench,
    )
    executors: dict[tuple[str, str], ClaimedSkillExecutor] = {
        ("video", "structured-report"): video,
        ("video", "video-article"): video,
        ("screenplay", "screenplay-analysis"): ScreenplayAnalysisExecutor(
            repository=persistence,
            loader=screenplay_loader,
            resolver=ConfiguredScreenplayAnalyzerResolver(resolver),
            clock=utc_now,
            max_single_call_characters=settings.analysis_screenplay_single_call_characters,
            timeout_seconds=settings.analysis_timeout_seconds,
        ),
        ("screenplay", "structured-report"): DocumentOrganizationExecutor(
            repository,
            storage,
            resolver,
            settings.analysis_workspace_root,
            bucket=settings.minio_bucket,
            maximum_bytes=settings.analysis_max_screenplay_bytes,
            maximum_characters=settings.analysis_screenplay_single_call_characters,
            timeout_seconds=settings.analysis_timeout_seconds,
        ),
    }
    skills = SkillActivities(repository, persistence, executors, settings)
    return AnalysisWorkerRuntime(skills, loader, screenplay_loader, engine)


async def execute_command(
    body: bytes, *, skills: SkillActivities, timeout: float
) -> None:
    if not 0 < len(body) <= 512:
        raise ValueError("invalid command size")
    event = EventEnvelope.from_bytes(body)
    payload = event.payload
    if (
        event.event_type != "analysis.requested"
        or set(payload) != {"job_id", "run_id", "run_no", "version"}
        or payload["job_id"] != str(event.aggregate_id)
        or type(payload["run_no"]) is not int
        or payload["run_no"] < 1
        or type(payload["version"]) is not int
        or payload["version"] < 0
        or not isinstance(payload["run_id"], str)
        or str(UUID(payload["run_id"])) != payload["run_id"]
    ):
        raise ValueError("invalid skill")
    command = SkillCommand(
        str(event.aggregate_id), payload["run_id"], payload["run_no"], timeout
    )
    await skills.run(command)


async def run(settings: Settings | None = None, *, check: bool = False) -> None:
    settings = settings or get_settings_for_role("analysis-worker")
    if not settings.analysis_configured:
        return
    # The parent closes stdin immediately. No arbitrary argv or subprocess output.
    body = b"" if check else sys.stdin.buffer.read(513)
    if not body and not check:
        raise ValueError("missing command")
    stop = asyncio.Event()
    install_signal_handlers(stop)
    configure_video_observation_logging()
    runtime = build_runtime(settings)
    try:
        await runtime.loader.prepare_root()
        await runtime.screenplay_loader.prepare_root()
        if check:
            print(
                json.dumps(
                    {
                        "version": settings.app_version,
                        "schema": ANALYSIS_MESSAGE_SCHEMA_VERSION,
                        "interval": settings.analysis_worker_heartbeat_seconds,
                        "timeout": settings.analysis_timeout_seconds,
                    }
                )
            )
            return
        if stop.is_set():
            return
        async with asyncio.TaskGroup() as tasks:
            work = tasks.create_task(
                execute_command(
                    body,
                    skills=runtime.skills,
                    timeout=settings.analysis_timeout_seconds,
                )
            )
            shutdown = tasks.create_task(stop.wait())
            _, pending = await asyncio.wait(
                (work, shutdown), return_when=asyncio.FIRST_COMPLETED
            )
            for task in pending:
                task.cancel()
    finally:
        await asyncio.shield(runtime.engine.dispose())


if __name__ == "__main__":
    asyncio.run(run(check=sys.argv[1:] == ["--check"]))
