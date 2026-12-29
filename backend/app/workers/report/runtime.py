"""Report publication, recovery and artifact lifecycle inside the worker process."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from app.core.config import Settings
from app.core.db import create_session_factory
from app.core.supervision import supervise_group
from app.integrations.analysis_report_docx import PythonDocxAnalysisReportRenderer
from app.integrations.messaging.kafka import KafkaConsumer
from app.integrations.object_storage import MinioObjectStorage
from app.repositories.analysis.report_repository import (
    SqlAlchemyAnalysisReportRepository,
)
from app.workers.report.consumer import process_delivery
from app.workers.report.lifecycle import ReportLifecycleWorker
from app.workers.report.publisher import ReportPublisher
from app.workers.report.sweeper import ReportRecoverySweeper
from sqlalchemy.ext.asyncio import AsyncEngine


def _utc_now() -> datetime:
    return datetime.now(UTC)


@dataclass(slots=True)
class ReportRuntime:
    consumer: KafkaConsumer
    sweeper: ReportRecoverySweeper
    lifecycle: ReportLifecycleWorker

    async def serve(self, stop: asyncio.Event) -> None:
        await supervise_group(
            stop, self.consumer.run, self.sweeper.run, self.lifecycle.run
        )

    async def close(self) -> None:
        pass


def build_runtime(
    settings: Settings, engine: AsyncEngine, *, worker_id: str
) -> ReportRuntime:
    storage = MinioObjectStorage(settings)
    repository = SqlAlchemyAnalysisReportRepository(create_session_factory(engine))
    publisher = ReportPublisher(
        repository,
        storage,
        PythonDocxAnalysisReportRenderer(),
        bucket=settings.minio_bucket,
        max_bytes=settings.analysis_report_max_bytes,
        worker_id=worker_id,
        clock=_utc_now,
    )
    handler = publisher
    return ReportRuntime(
        consumer=KafkaConsumer(
            settings.kafka_bootstrap_servers,
            "analysis.report.publish.requested",
            lambda message: process_delivery(message, handler),
            workers=settings.import_report_workers,
        ),
        sweeper=ReportRecoverySweeper(repository, _utc_now),
        lifecycle=ReportLifecycleWorker(
            repository,
            storage,
            _utc_now,
            interval=settings.analysis_report_gc_interval_seconds,
            batch_size=settings.analysis_report_gc_batch_size,
            orphan_grace=timedelta(
                seconds=settings.analysis_report_orphan_grace_seconds
            ),
            delete_timeout=settings.artifact_delete_timeout_seconds,
        ),
    )
