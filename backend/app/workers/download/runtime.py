"""Kafka inspection and download consumers inside the worker process."""

from __future__ import annotations

import asyncio
import hashlib
import os
import socket
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from app.core.config import Settings
from app.core.db import create_session_factory
from app.core.security.url_cipher import URLCipher
from app.core.supervision import supervise_group
from app.integrations.media_runner import MediaRunnerHttpClient
from app.integrations.media_runner_factory import session_media_runner
from app.integrations.messaging.kafka import KafkaConsumer
from app.integrations.object_storage import MinioObjectStorage
from app.integrations.readiness import assert_download_execution_schema
from app.integrations.thumbnail_storage import MinioThumbnailStorage
from app.integrations.url_security import FernetUrlEnvelope, MediaUrlValidator
from app.repositories.downloads.execution import DownloadExecutionRepository
from app.repositories.downloads.intent_repository import IntentRepository
from app.repositories.downloads.repository import SqlAlchemyDownloadRepository
from app.services.download_execution.models import DownloadExecutionSettings
from app.services.download_execution.service import DownloadExecution
from app.services.downloads.fingerprints import HmacRequestFingerprinter
from app.services.downloads.inspect_media import InspectMedia
from app.services.downloads.thumbnail_use_cases import PersistThumbnail
from app.workers.download import INSPECTION_WORKERS
from app.workers.download.activities import InspectionActivities
from app.workers.download.consumer import process_delivery
from app.workers.download.sweeper import DownloadRecoverySweeper, RecoverySettings
from app.workers.download.thumbnail import ArtifactThumbnailRecovery
from app.workers.download.workspace import SharedWorkspaceCleaner
from app.workers.runner.provider_registry import configure_provider_instances
from sqlalchemy.ext.asyncio import AsyncEngine


@dataclass(slots=True)
class DownloadWorkerRuntime:
    consumer: KafkaConsumer
    sweeper: DownloadRecoverySweeper
    storage: MinioObjectStorage
    runner: MediaRunnerHttpClient
    engine: AsyncEngine
    inspect: KafkaConsumer
    cancel: KafkaConsumer

    async def serve(self, stop: asyncio.Event) -> None:
        await _serve(self, stop)

    async def close(self) -> None:
        await self.runner.close()


def build_runtime(settings: Settings, engine: AsyncEngine) -> DownloadWorkerRuntime:
    configure_provider_instances(settings.peertube_allowed_instances)
    sessions = create_session_factory(engine)
    raw_repository = SqlAlchemyDownloadRepository(sessions)
    repository = DownloadExecutionRepository(raw_repository)
    workspace_cleaner = SharedWorkspaceCleaner(settings.runner_workspace_root)
    runner = session_media_runner(settings)
    storage = MinioObjectStorage(settings)
    thumbnail_recovery = ArtifactThumbnailRecovery(
        PersistThumbnail(
            raw_repository,
            MinioThumbnailStorage(
                storage,
                max_bytes=settings.download_thumbnail_max_bytes,
            ),
        ),
        ffmpeg_binary=settings.download_thumbnail_ffmpeg_binary,
        timeout_seconds=settings.download_thumbnail_timeout_seconds,
        max_bytes=settings.download_thumbnail_max_bytes,
    )
    execution = DownloadExecution(
        repository=repository,
        runner=runner,
        storage=storage,
        url_cipher=FernetUrlEnvelope(
            URLCipher(settings.url_encryption_key.get_secret_value().encode()),
            key_id=settings.url_encryption_key_id,
        ),
        workspace_cleaner=workspace_cleaner,
        clock=_utc_now,
        settings=DownloadExecutionSettings(
            worker_id=_worker_id(),
            bucket=settings.minio_bucket,
            workspace_root=settings.runner_workspace_root,
            lease_for=timedelta(seconds=settings.job_lease_seconds),
            heartbeat_interval=settings.heartbeat_interval_seconds,
            max_file_size_bytes=settings.max_file_size_bytes,
        ),
        thumbnail_recovery=thumbnail_recovery,
    )

    intents = IntentRepository(sessions)
    envelope = FernetUrlEnvelope(
        URLCipher(settings.url_encryption_key.get_secret_value().encode()),
        key_id=settings.url_encryption_key_id,
    )
    inspection_activities = InspectionActivities(
        intents,
        InspectMedia(
            repository=raw_repository,
            runner=runner,
            url_validator=MediaUrlValidator(),
            url_cipher=envelope,
            fingerprinter=HmacRequestFingerprinter(
                settings.request_fingerprint_secret.get_secret_value().encode()
            ),
            now=_utc_now,
            new_id=uuid4,
            inspection_ttl=timedelta(seconds=settings.inspection_ttl_seconds),
            max_duration_seconds=settings.max_video_duration_seconds,
        ),
        envelope,
        clock=_utc_now,
    )
    handler = execution
    return DownloadWorkerRuntime(
        inspect=KafkaConsumer(
            settings.kafka_bootstrap_servers,
            "download.intent.requested",
            inspection_activities.consume,
            workers=INSPECTION_WORKERS,
        ),
        cancel=KafkaConsumer(
            settings.kafka_bootstrap_servers,
            "download.intent.cancelled",
            inspection_activities.consume,
        ),
        consumer=KafkaConsumer(
            settings.kafka_bootstrap_servers,
            "download.requested",
            lambda message: process_delivery(message, handler),
            workers=settings.download_worker_threads,
        ),
        sweeper=DownloadRecoverySweeper(
            raw_repository,
            _utc_now,
            RecoverySettings(
                interval=min(5.0, settings.heartbeat_interval_seconds),
                batch_size=100,
                queued_stale_after=timedelta(
                    seconds=settings.download_queued_recovery_seconds
                ),
                workspace_gc_after=timedelta(
                    seconds=settings.download_workspace_gc_seconds
                ),
            ),
            workspace_cleaner,
        ),
        storage=storage,
        runner=runner,
        engine=engine,
    )


async def _serve(runtime: DownloadWorkerRuntime, stop: asyncio.Event) -> None:
    await assert_download_execution_schema(runtime.engine)
    await supervise_group(
        stop,
        runtime.consumer.run,
        runtime.inspect.run,
        runtime.cancel.run,
        runtime.sweeper.run,
    )


def _worker_id() -> str:
    hostname = socket.gethostname()
    digest = hashlib.sha256(hostname.encode()).hexdigest()[:12]
    return f"download-{hostname[:64]}-{digest}-{os.getpid()}"


def _utc_now() -> datetime:
    return datetime.now(UTC)
