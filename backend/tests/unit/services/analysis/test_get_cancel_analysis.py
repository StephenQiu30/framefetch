from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime
from unittest.mock import Mock
from uuid import UUID, uuid4

import pytest
from app.services.analysis.cancel_analysis import CancelAnalysis
from app.services.analysis.errors import (
    AnalysisApplicationError,
    AnalysisApplicationErrorCode,
)
from app.services.analysis.get_analysis import GetAnalysis
from app.services.analysis.retry_analysis import RetryAnalysis
from app.services.analysis.rules.enums import AnalysisInputKind, AnalysisStatus
from app.services.analysis.rules.result_items import Shot
from app.services.analysis.rules.result_models import (
    AnalysisMedia,
    EvidenceSummary,
    ProductionAdvice,
    VideoAnalysisResult,
)
from app.services.analysis.rules.video_scene import VideoScene
from tests.unit.repositories.analysis.factories import ArtifactSeed, analysis_command
from tests.unit.services.analysis.fakes import FakeRepository

NOW = datetime(2026, 8, 6, 8, tzinfo=UTC)
OWNER = "a" * 64
JOB_ID = UUID("22222222-2222-4222-8222-222222222222")


RESULT = VideoAnalysisResult(
    language="zh-CN",
    title="可验证视觉分析",
    summary=EvidenceSummary(text="摘要", evidence_shot_ids=("shot-1",)),
    media=AnalysisMedia(duration_ms=1_000, container="mp4", size_bytes=100),
    shot_count=1,
    shots=(
        Shot(
            id="shot-1",
            index=1,
            start_ms=0,
            end_ms=1_000,
            representative_frame_ms=500,
            description="开场画面",
            transition_in="none",
            shot_size="wide",
            camera_motion="static",
            narrative_function="建立故事空间。",
            highlight_score=3,
            visual_tags=("开场",),
            asset_ids=(),
        ),
    ),
    scenes=(
        VideoScene(
            id="scene-1",
            index=1,
            title="开场建立",
            start_ms=0,
            end_ms=1_000,
            location="室内空间",
            description="单镜头建立开场空间。",
            narrative_function="建立故事空间。",
            visual_rules=("固定广角构图",),
            continuity_risks=(),
            evidence_shot_ids=("shot-1",),
        ),
    ),
    highlights=(),
    assets=(),
    production_advice=ProductionAdvice(
        summary="优先还原开场镜头。",
        priority_shot_ids=("shot-1",),
        recommended_extensions=("镜头 Prompt",),
    ),
)


async def saved_job(repository: FakeRepository) -> None:
    source = ArtifactSeed(uuid4(), uuid4(), OWNER, "b" * 64)
    await repository.create_job_and_enqueue(
        analysis_command(source, job_id=JOB_ID), now=NOW
    )


@pytest.mark.parametrize(
    "kind,enabled_inputs",
    [("video", frozenset()), ("screenplay", frozenset({AnalysisInputKind.VIDEO}))],
)
async def test_disabled_retries_leave_existing_job_and_outbox_untouched(
    kind, enabled_inputs
):
    repository = FakeRepository()
    await saved_job(repository)
    before = replace(repository.jobs[JOB_ID], status="failed", input_kind=kind)
    repository.jobs[JOB_ID] = before
    outbox = repository.outbox_events
    catalog = Mock()
    retry = RetryAnalysis(
        repository,
        now=lambda: NOW,
        new_id=uuid4,
        skill_catalog=catalog,
        enabled_inputs=enabled_inputs,
    )
    for owner, code in (
        ("c" * 64, AnalysisApplicationErrorCode.NOT_FOUND),
        (OWNER, AnalysisApplicationErrorCode.SERVICE_UNAVAILABLE),
    ):
        with pytest.raises(AnalysisApplicationError) as error:
            await retry(JOB_ID, owner, "retry-once")
        assert error.value.code is code
    catalog.resolve.assert_not_called()
    assert repository.jobs[JOB_ID] == before
    assert repository.outbox_events == outbox
    assert (
        await GetAnalysis(repository)(JOB_ID, OWNER)
    ).status is AnalysisStatus.FAILED


async def test_enabled_video_retries_once_without_requiring_a_live_consumer():
    repository = FakeRepository()
    await saved_job(repository)
    repository.jobs[JOB_ID] = replace(repository.jobs[JOB_ID], status="failed")
    outbox = repository.outbox_events
    retry = RetryAnalysis(
        repository,
        now=lambda: NOW,
        new_id=uuid4,
        skill_catalog=Mock(),
        enabled_inputs=frozenset({AnalysisInputKind.VIDEO}),
    )
    first = await retry(JOB_ID, OWNER, "retry-once")
    replay = await retry(JOB_ID, OWNER, "retry-once")
    assert first.run_id == replay.run_id
    assert repository.outbox_events == outbox + 1


@pytest.mark.asyncio
async def test_get_requires_owner_and_returns_result_only_for_success() -> None:
    repository = FakeRepository()
    await saved_job(repository)
    repository.jobs[JOB_ID] = replace(
        repository.jobs[JOB_ID],
        status="succeeded",
        progress=100,
        finished_at=NOW,
    )
    repository.results[JOB_ID] = RESULT

    view = await GetAnalysis(repository)(JOB_ID, OWNER)
    assert view.status is AnalysisStatus.SUCCEEDED
    assert view.result == RESULT
    assert not hasattr(view, "artifact_id")

    with pytest.raises(AnalysisApplicationError) as caught:
        await GetAnalysis(repository)(JOB_ID, "c" * 64)
    assert caught.value.code is AnalysisApplicationErrorCode.NOT_FOUND


@pytest.mark.asyncio
async def test_success_without_atomic_result_is_internal_error() -> None:
    repository = FakeRepository()
    await saved_job(repository)
    repository.jobs[JOB_ID] = replace(repository.jobs[JOB_ID], status="succeeded")

    with pytest.raises(AnalysisApplicationError) as caught:
        await GetAnalysis(repository)(JOB_ID, OWNER)
    assert caught.value.code is AnalysisApplicationErrorCode.INTERNAL_ERROR


@pytest.mark.asyncio
async def test_cancel_is_owner_scoped_and_maps_terminal_conflict() -> None:
    repository = FakeRepository()
    await saved_job(repository)
    cancel = CancelAnalysis(repository, now=lambda: NOW)

    cancelled = await cancel(JOB_ID, OWNER)
    assert cancelled.status is AnalysisStatus.CANCELLED

    repository.jobs[JOB_ID] = replace(repository.jobs[JOB_ID], status="succeeded")
    with pytest.raises(AnalysisApplicationError) as conflict:
        await cancel(JOB_ID, OWNER)
    assert conflict.value.code is AnalysisApplicationErrorCode.INVALID_STATE

    with pytest.raises(AnalysisApplicationError) as hidden:
        await cancel(JOB_ID, "d" * 64)
    assert hidden.value.code is AnalysisApplicationErrorCode.NOT_FOUND
