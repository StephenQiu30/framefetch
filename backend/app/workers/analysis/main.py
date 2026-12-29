"""Containerized Kafka worker process for official AI API skill execution."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import timedelta
from functools import partial
from uuid import UUID

from app.core.config import Settings, get_settings_for_role
from app.core.db import create_engine, create_session_factory
from app.core.security.ai_provider_cipher import FernetAiProviderSecretCipher
from app.core.security.url_cipher import URLCipher
from app.core.supervision import install_signal_handlers, run_resilient
from app.integrations.messaging.envelope import EventEnvelope
from app.integrations.messaging.kafka import KafkaConsumer, KafkaDelivery
from app.integrations.object_storage import MinioObjectStorage
from app.repositories.ai_provider_repository import SqlAlchemyAiProviderRepository
from app.repositories.analysis.execution import AnalysisExecutionPersistence
from app.repositories.analysis.repository import SqlAlchemyAnalysisRepository
from app.repositories.analysis.worker_registry import (
    ANALYSIS_MESSAGE_SCHEMA_VERSION,
    SqlAlchemyAnalysisWorkerRegistry,
)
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
from app.workers.analysis.heartbeat import AnalysisWorkerHeartbeat
from app.workers.analysis.providers import ConfiguredAnalyzerResolver
from app.workers.analysis.screenplay_artifacts import LocalScreenplayArtifactLoader
from app.workers.analysis.screenplay_providers import (
    ConfiguredScreenplayAnalyzerResolver,
)
from app.workers.analysis.skill_activities import ClaimedSkillExecutor, SkillActivities
from app.workers.analysis.utilities import utc_now, worker_id
from sqlalchemy.ext.asyncio import AsyncEngine


@dataclass(slots=True)
class AnalysisWorkerRuntime:
    skills: SkillActivities
    brokers: str
    timeout: float
    heartbeat: AnalysisWorkerHeartbeat
    storage: MinioObjectStorage
    loader: LocalAnalysisArtifactLoader
    engine: AsyncEngine
    resolver: ConfiguredAnalyzerResolver
    screenplay_loader: LocalScreenplayArtifactLoader

    async def close(self) -> None:
        try:
            await self.heartbeat.close()
        finally:
            await self.engine.dispose()


def build_runtime(settings: Settings) -> AnalysisWorkerRuntime:
    minio_access_key, minio_secret_key = settings.analysis_minio_credentials()
    host_settings = settings.model_copy(
        update={
            "database_url": settings.analysis_database_url,
            "minio_endpoint": settings.analysis_minio_endpoint,
            "minio_access_key": minio_access_key,
            "minio_secret_key": minio_secret_key,
        }
    )
    engine = create_engine(host_settings.database_url)
    sessions = create_session_factory(engine)
    resolver = ConfiguredAnalyzerResolver(
        settings,
        SqlAlchemyAiProviderRepository(sessions),
        FernetAiProviderSecretCipher(
            URLCipher(settings.url_encryption_key.get_secret_value().encode()),
            key_id=settings.url_encryption_key_id,
        ),
    )
    runtime_worker_id = worker_id()
    worker_registry = SqlAlchemyAnalysisWorkerRegistry(
        sessions,
        expected_app_version=settings.app_version,
        expected_message_schema_version=ANALYSIS_MESSAGE_SCHEMA_VERSION,
        stale_after=timedelta(seconds=settings.analysis_worker_stale_seconds),
    )
    storage = MinioObjectStorage(host_settings)
    loader = LocalAnalysisArtifactLoader(
        storage,
        workspace_root=settings.analysis_workspace_root,
        bucket=settings.minio_bucket,
        max_source_bytes=settings.max_file_size_bytes,
    )
    repository = SqlAlchemyAnalysisRepository(sessions)
    persistence = AnalysisExecutionPersistence(
        repository, SqlAlchemyDownloadRepository(sessions)
    )
    screenplay_loader = LocalScreenplayArtifactLoader(
        storage,
        workspace_root=settings.analysis_workspace_root,
        bucket=settings.minio_bucket,
        max_source_bytes=settings.analysis_max_screenplay_bytes,
    )
    executors: dict[tuple[str, str], ClaimedSkillExecutor] = {
        ("video", "structured-report"): VideoAnalysisExecutor(
            repository=persistence,
            loader=loader,
            resolver=resolver,
            clock=utc_now,
            storage=storage,
        ),
        ("video", "video-article"): VideoAnalysisExecutor(
            repository=persistence,
            loader=loader,
            resolver=resolver,
            clock=utc_now,
            storage=storage,
        ),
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
    return AnalysisWorkerRuntime(
        skills=SkillActivities(repository, persistence, executors, settings),
        brokers=settings.kafka_bootstrap_servers,
        timeout=settings.analysis_timeout_seconds,
        heartbeat=AnalysisWorkerHeartbeat(
            worker_registry,
            worker_id=runtime_worker_id,
            app_version=settings.app_version,
            message_schema_version=ANALYSIS_MESSAGE_SCHEMA_VERSION,
            interval=settings.analysis_worker_heartbeat_seconds,
            clock=utc_now,
        ),
        storage=storage,
        loader=loader,
        engine=engine,
        resolver=resolver,
        screenplay_loader=screenplay_loader,
    )


async def run(settings: Settings | None = None) -> None:
    configure_video_observation_logging()
    runtime = build_runtime(settings or get_settings_for_role("analysis-worker"))
    stop = asyncio.Event()
    install_signal_handlers(stop)
    try:
        await runtime.loader.prepare_root()
        await runtime.screenplay_loader.prepare_root()
        # Every enabled task resolves its configured provider at execution time.
        await _serve(runtime, stop)
    finally:
        stop.set()
        await asyncio.shield(runtime.close())


async def _serve(runtime: AnalysisWorkerRuntime, stop: asyncio.Event) -> None:
    consumer = KafkaConsumer(
        runtime.brokers,
        "analysis.requested",
        partial(process_delivery, skills=runtime.skills, timeout=runtime.timeout),
    )
    async with asyncio.TaskGroup() as tasks:
        tasks.create_task(consumer.run(stop), name="analysis-skill-worker")
        tasks.create_task(
            run_resilient("heartbeat", runtime.heartbeat.run, stop),
            name="analysis-heartbeat",
        )


async def process_delivery(
    message: KafkaDelivery, *, skills: SkillActivities, timeout: float
) -> None:
    try:
        event = EventEnvelope.from_bytes(message.body)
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
    except ValueError:
        await message.nack(requeue=False)
        return
    # The report publication event is durable when run() returns. Exceptions
    # leave this partition uncommitted for a fresh read of the job and lease.
    await skills.run(command)
    await message.ack()


def main(settings: Settings | None = None) -> None:
    asyncio.run(run(settings))


if __name__ == "__main__":
    main()
