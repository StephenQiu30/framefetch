from __future__ import annotations

import asyncio
import hashlib
from dataclasses import replace
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from app.core.config import Settings
from app.integrations.ai_api.errors import AnalysisCliError
from app.services.analysis.rules.enums import AnalysisInputKind
from app.services.analysis.skills.registry import BUILTIN_ANALYSIS_SKILLS
from app.services.analysis_execution.document_organization import (
    DocumentOrganizationExecutor,
)
from app.services.analysis_execution.errors import AnalysisExecutionError
from app.services.analysis_execution.models import (
    ScreenplaySceneSource,
)
from app.services.analysis_execution.monitor import AnalysisLeaseMonitor
from app.services.analysis_execution.ports import (
    AnalyzerSelection,
    ExecutionRouteInfo,
)
from app.services.analysis_execution.screenplay_executor import (
    ScreenplayAnalysisExecutor,
)
from app.services.analysis_execution.video_executor import VideoAnalysisExecutor
from app.workers.analysis import skill_activities
from app.workers.analysis.failover import ExecutionRoute, FailoverAnalyzer
from app.workers.analysis.skill_activities import SkillActivities
from app.workers.analysis.skill_workflow import SkillCommand
from tests.unit.workers.analysis.fakes import (
    NOW,
    FakeLoader,
    FakeRepository,
    running_job,
)
from tests.unit.workers.analysis.fixtures import valid_mapping, valid_screenplay_mapping


@pytest.mark.asyncio
async def test_video_executor_rejects_text_only_model_before_any_model_call(
    tmp_path,
) -> None:
    job = replace(running_job(), input_kind="video", skill_id="video-breakdown")
    repository = FakeRepository(job)
    loader = FakeLoader(tmp_path)
    (tmp_path / "source.mp4").write_bytes(b"video")
    called = 0

    class TextOnlyAnalyzer:
        supports_skill_images = True

        async def analyze(self, request: object) -> object:
            nonlocal called
            called += 1
            return valid_mapping()

    class TextOnlyResolver:
        async def resolve(self) -> AnalyzerSelection:
            return AnalyzerSelection(
                analyzer=TextOnlyAnalyzer(),
                provider="deepseek-main",
                model="deepseek-chat",
                cli_version="official-deepseek/1.0",
                binding_sha256="a" * 64,
                supports_vision=False,
            )

    executor = VideoAnalysisExecutor(
        repository=repository,  # type: ignore[arg-type]
        loader=loader,  # type: ignore[arg-type]
        resolver=TextOnlyResolver(),  # type: ignore[arg-type]
        clock=lambda: NOW,
    )
    monitor = AnalysisLeaseMonitor(
        repository=repository,  # type: ignore[arg-type]
        job_id=job.id,
        run_id=job.run_id,
        owner="worker",
        attempt=1,
        clock=lambda: NOW,
        lease_for=timedelta(seconds=60),
        interval=1,
    )

    with pytest.raises(AnalysisExecutionError) as err:
        await executor.execute(job, monitor)

    assert err.value.code == "analysis_cli_unsupported"
    assert err.value.no_model_execution is True
    assert called == 0
    assert loader.cleaned is True


@pytest.mark.asyncio
async def test_document_organization_allows_text_only_model(tmp_path) -> None:
    text = "# Title\n\nBody text.\n"
    digest = hashlib.sha256(text.encode()).hexdigest()
    skill = BUILTIN_ANALYSIS_SKILLS.get("article-format", AnalysisInputKind.SCREENPLAY)
    assert skill is not None
    job = replace(
        running_job(),
        input_kind="screenplay",
        result_contract="structured-report",
        skill_id="article-format",
        skill_instructions=skill.instructions,
        skill_instructions_sha256=skill.instructions_sha256,
        input_sha256=digest,
        document_id=running_job().id,
    )
    repository = FakeRepository(job)
    repository.get_document_text_source = AsyncMock(
        return_value=SimpleNamespace(
            document_id=job.document_id,
            owner_hash=job.owner_hash,
            bucket="video-artifacts",
            object_key=f"documents/{job.document_id}/1/document.md",
            sha256=digest,
            size_bytes=len(text.encode()),
            character_count=len(text),
        )
    )
    repository.bind_execution = AsyncMock()
    storage = SimpleNamespace(read_bounded=AsyncMock(return_value=text.encode()))

    class TextGenerator:
        async def generate_content(self, request: object) -> object:
            return {
                "groups": [
                    {
                        "block_ids": ["block-001", "block-002"],
                        "heading_block_id": "block-001",
                        "reason": "保留唯一章节与正文段落。",
                    }
                ]
            }

    class TextOnlyResolver:
        async def resolve(self) -> AnalyzerSelection:
            return AnalyzerSelection(
                analyzer=TextGenerator(),  # type: ignore[arg-type]
                provider="deepseek-main",
                model="deepseek-chat",
                cli_version="official-deepseek/1.0",
                binding_sha256="b" * 64,
                supports_vision=False,
            )

    executor = DocumentOrganizationExecutor(
        repository,  # type: ignore[arg-type]
        storage,  # type: ignore[arg-type]
        TextOnlyResolver(),  # type: ignore[arg-type]
        tmp_path,
        bucket="video-artifacts",
        maximum_bytes=1024 * 1024,
        maximum_characters=100_000,
        timeout_seconds=60.0,
    )
    monitor = AnalysisLeaseMonitor(
        repository=repository,  # type: ignore[arg-type]
        job_id=job.id,
        run_id=job.run_id,
        owner="worker",
        attempt=1,
        clock=lambda: NOW,
        lease_for=timedelta(seconds=60),
        interval=1,
    )

    output = await executor.execute(job, monitor)
    assert (output.provider, output.model) == ("deepseek-main", "deepseek-chat")


@pytest.mark.asyncio
async def test_failover_records_executed_route_and_skips_completed_step_on_replay(
    tmp_path,
) -> None:
    text = "INT. ROOM - DAY\n\nDialogue.\n"
    digest = hashlib.sha256(text.encode()).hexdigest()
    skill = BUILTIN_ANALYSIS_SKILLS.get(
        "screenplay-analysis", AnalysisInputKind.SCREENPLAY
    )
    assert skill is not None
    job = replace(
        running_job(),
        input_kind="screenplay",
        result_contract="screenplay-analysis",
        skill_id="screenplay-analysis",
        skill_instructions=skill.instructions,
        skill_instructions_sha256=skill.instructions_sha256,
    )
    repository = FakeRepository(job)
    repository.bind_execution = AsyncMock()
    screenplay_path = tmp_path / "input" / "screenplay.md"
    screenplay_path.parent.mkdir(parents=True)
    screenplay_path.write_text(text, encoding="utf-8")

    class LocalScreenplayLoader:
        async def materialize(
            self, source: object, **kwargs: object
        ) -> SimpleNamespace:
            return SimpleNamespace(workspace=tmp_path, screenplay=screenplay_path)

        async def cleanup(self, local: object) -> None:
            return None

    repository.get_screenplay_source = AsyncMock(
        return_value=SimpleNamespace(
            artifact_id=job.id,
            document_id=job.id,
            owner_hash="owner",
            bucket="video-artifacts",
            object_key="screenplay.md",
            sha256=digest,
            size_bytes=len(text.encode()),
            character_count=len(text),
            detected_language="mixed",
            scenes=(ScreenplaySceneSource("scene-1", 0, len(text)),),
        )
    )

    primary_calls = 0
    fallback_calls = 0

    class PrimaryFails429:
        async def analyze_screenplay(self, request: object) -> object:
            nonlocal primary_calls
            primary_calls += 1
            raise AnalysisCliError(
                "analysis_provider_rate_limited", no_model_execution=True
            )

        async def synthesize_screenplay_analysis(self, request: object) -> object:
            raise AssertionError("should not synthesize single call")

    class FallbackSucceeds:
        async def analyze_screenplay(self, request: object) -> object:
            nonlocal fallback_calls
            fallback_calls += 1
            return valid_screenplay_mapping()

        async def synthesize_screenplay_analysis(self, request: object) -> object:
            raise AssertionError("should not synthesize single call")

    def make_failover_selection() -> AnalyzerSelection:
        primary_route = ExecutionRoute(
            analyzer=PrimaryFails429(),  # type: ignore[arg-type]
            provider="openai-main",
            model="gpt-4o",
            cli_version="official-openai/1.0",
            binding_sha256="1" * 64,
            supports_vision=True,
        )
        fallback_route = ExecutionRoute(
            analyzer=FallbackSucceeds(),  # type: ignore[arg-type]
            provider="deepseek-backup",
            model="deepseek-chat",
            cli_version="official-deepseek/1.0",
            binding_sha256="2" * 64,
            supports_vision=False,
        )
        router = FailoverAnalyzer(primary_route, fallback=fallback_route)
        return AnalyzerSelection(
            analyzer=router,  # type: ignore[arg-type]
            provider="openai-main",
            model="gpt-4o",
            cli_version="official-openai/1.0",
            binding_sha256="3" * 64,
            supports_vision=True,
            fallback_route=ExecutionRouteInfo(
                provider="deepseek-backup",
                model="deepseek-chat",
                cli_version="official-deepseek/1.0",
                binding_sha256="2" * 64,
                supports_vision=False,
            ),
            route_tracker=router.executed_route,
        )

    class ScreenplayFailoverResolver:
        async def resolve_screenplay(self) -> SimpleNamespace:
            sel = make_failover_selection()
            return SimpleNamespace(
                analyzer=sel.analyzer,
                provider=sel.provider,
                model=sel.model,
                cli_version=sel.cli_version,
                binding_sha256=sel.binding_sha256,
                supports_vision=sel.supports_vision,
                fallback_route=sel.fallback_route,
                route_tracker=sel.route_tracker,
                executed_route=sel.executed_route,
            )

    executor = ScreenplayAnalysisExecutor(
        repository=repository,  # type: ignore[arg-type]
        loader=LocalScreenplayLoader(),  # type: ignore[arg-type]
        resolver=ScreenplayFailoverResolver(),  # type: ignore[arg-type]
        clock=lambda: NOW,
        max_single_call_characters=120_000,
    )
    monitor = AnalysisLeaseMonitor(
        repository=repository,  # type: ignore[arg-type]
        job_id=job.id,
        run_id=job.run_id,
        owner="worker",
        attempt=1,
        clock=lambda: NOW,
        lease_for=timedelta(seconds=60),
        interval=1,
    )

    output = await executor.execute(job, monitor)
    assert output.provider == "deepseek-backup"
    assert output.model == "deepseek-chat"
    assert primary_calls == 1
    assert fallback_calls == 1

    # Replay after crash on same run_id skips completed paid step & stays on route
    replay_output = await executor.execute(job, monitor)
    assert replay_output.provider == "deepseek-backup"
    assert replay_output.model == "deepseek-chat"
    assert primary_calls == 1
    assert fallback_calls == 1


@pytest.mark.asyncio
async def test_cancel_requested_propagates_cancel_event_and_releases_lock(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(skill_activities.activity, "heartbeat", lambda: None)
    queued_job = replace(
        running_job(),
        status="queued",
        input_kind="video",
        result_contract="structured-report",
    )
    cancelled_job = replace(
        queued_job,
        status="running",
        cancel_requested_at=NOW,
    )
    repository = AsyncMock()
    repository.get_job.side_effect = [queued_job, cancelled_job]
    repository.claim_run.return_value = replace(queued_job, status="running")
    repository.fail_run.return_value = replace(queued_job, status="failed")

    observed_cancel_event = asyncio.Event()

    class HangingExecutor:
        async def execute(self, job: object, monitor: AnalysisLeaseMonitor) -> object:
            assert monitor.cancel_event is not None
            await monitor.cancel_event.wait()
            observed_cancel_event.set()
            raise asyncio.CancelledError

    activities = SkillActivities(
        repository,
        AsyncMock(),
        {("video", "structured-report"): HangingExecutor()},
        Settings(app_env="test", _env_file=None),
    )
    command = SkillCommand(
        str(queued_job.id), str(queued_job.run_id), queued_job.run_no
    )

    with pytest.raises(asyncio.CancelledError):
        await activities.run(command)

    assert observed_cancel_event.is_set()
    repository.fail_run.assert_awaited_once()
    assert activities._model_slot._value == 1
