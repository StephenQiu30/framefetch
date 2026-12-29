"""Host execution for formal analysis tasks, with fenced calls and bounded renewal."""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
from dataclasses import dataclass
from datetime import timedelta
from typing import Protocol
from uuid import UUID

from app.core.config import Settings
from app.repositories.analysis.repository import SqlAlchemyAnalysisRepository
from app.repositories.analysis.repository_serialization import analysis_result_document
from app.services.analysis.models import AnalysisJobSnapshot, AnalysisPublish
from app.services.analysis.rules.enums import AnalysisStage
from app.services.analysis_execution.errors import classify_analysis_failure
from app.services.analysis_execution.models import AnalysisExecutionOutput
from app.services.analysis_execution.monitor import AnalysisLeaseMonitor
from app.services.analysis_execution.ports import AnalysisExecutionRepository
from app.workers.analysis.command import SkillCommand
from app.workers.analysis.utilities import utc_now

_log = logging.getLogger(__name__)
_HEARTBEAT_DB_TIMEOUT_SECONDS = 15
_HEARTBEAT_INTERVAL_SECONDS = 5


class ClaimedSkillExecutor(Protocol):
    async def execute(
        self, job: AnalysisJobSnapshot, monitor: AnalysisLeaseMonitor
    ) -> AnalysisExecutionOutput: ...


@dataclass
class _State:
    cancel_event: asyncio.Event
    job: AnalysisJobSnapshot | None = None
    monitor: AnalysisLeaseMonitor | None = None
    closing: bool = False


class SkillActivities:
    def __init__(
        self,
        repository: SqlAlchemyAnalysisRepository,
        persistence: AnalysisExecutionRepository,
        executors: dict[tuple[str, str], ClaimedSkillExecutor],
        settings: Settings,
    ) -> None:
        self.repository, self.persistence, self.executors, self.settings = (
            repository,
            persistence,
            executors,
            settings,
        )
        self._model_slot = asyncio.Semaphore(1)

    async def run(self, command: SkillCommand) -> str:
        identifier, run_id = UUID(command.job_id), UUID(command.run_id)
        cancel_event = asyncio.Event()
        state = _State(cancel_event=cancel_event)
        parent = asyncio.current_task()
        heartbeat: asyncio.Task[None] | None = None
        acquired = False
        started = utc_now()
        execution_deadline = started + timedelta(seconds=command.timeout_seconds)
        try:
            waiting = await self.repository.get_job(identifier)
            if (
                waiting is None
                or waiting.run_id != run_id
                or waiting.run_no != command.run_no
            ):
                return "superseded"
            if waiting.status == "running" and waiting.stage != "publishing":
                return await self._reconcile(waiting)
            if waiting.status != "queued":
                return waiting.status
            executor = self.executors.get((waiting.input_kind, waiting.result_contract))
            if executor is None:
                return await self._close(command, "analysis_cli_unsupported")
            heartbeat = asyncio.create_task(self._heartbeat(command, state, parent))
            await asyncio.wait_for(
                self._model_slot.acquire(),
                timeout=max(0, (execution_deadline - utc_now()).total_seconds()),
            )
            acquired = True
            claimed = await self.repository.claim_run(
                identifier,
                run_id,
                command.run_no,
                command.owner,
                utc_now(),
                timedelta(seconds=60),
            )
            if claimed is None:
                return "superseded"
            state.job = claimed
            if (
                hashlib.sha256(claimed.skill_instructions.encode()).hexdigest()
                != claimed.skill_instructions_sha256
            ):
                raise ValueError("frozen Skill method differs")
            state.monitor = AnalysisLeaseMonitor(
                repository=self.persistence,
                job_id=identifier,
                run_id=run_id,
                owner=command.owner,
                attempt=claimed.attempt,
                clock=utc_now,
                lease_for=timedelta(seconds=60),
                interval=5,
                execution_deadline=execution_deadline,
                cancel_event=cancel_event,
            )
            async with asyncio.timeout(
                max(0, (execution_deadline - utc_now()).total_seconds())
            ):
                output = await executor.execute(claimed, state.monitor)
                await state.monitor.advance(AnalysisStage.VALIDATING, 90)
                if (
                    len(
                        json.dumps(
                            analysis_result_document(output.result), ensure_ascii=False
                        ).encode()
                    )
                    > 1024**2
                ):
                    raise ValueError("analysis result exceeds its JSON byte limit")
                heartbeat.cancel()
                await asyncio.gather(heartbeat, return_exceptions=True)
                current = await self.repository.get_job(identifier)
                if current is None or current.run_id != run_id:
                    return "superseded"
                saved = await self.repository.publish_result(
                    AnalysisPublish(
                        job_id=identifier,
                        run_id=run_id,
                        result=output.result,
                        lease_owner=command.owner,
                        expected_version=current.version,
                        provider=output.provider,
                        model=output.model,
                        cli_version=output.cli_version,
                        now=utc_now(),
                        native_markdown=output.native_markdown,
                        native_artifacts=output.native_artifacts,
                        native_bucket=output.native_bucket,
                    )
                )
                return saved.status
        except asyncio.CancelledError:
            state.closing = True
            cancel_event.set()
            if heartbeat is not None:
                heartbeat.cancel()
            await asyncio.shield(self._close(command, "worker_lost"))
            raise
        except ValueError:
            state.closing = True
            return await self._close(
                command,
                "invalid_model_output" if state.job is not None else "worker_lost",
            )
        except Exception as error:
            state.closing = True
            code = classify_analysis_failure(error)
            if code is not None:
                return await self._close(command, code.value)
            raise RuntimeError("Skill infrastructure unavailable") from None
        finally:
            cancel_event.set()
            if acquired:
                self._model_slot.release()
            if heartbeat is not None:
                heartbeat.cancel()
                await asyncio.gather(heartbeat, return_exceptions=True)

    async def _reconcile(self, job: AnalysisJobSnapshot) -> str:
        now = utc_now()
        if job.lease_expires_at is not None and job.lease_expires_at > now:
            raise RuntimeError("previous execution still active")
        # A heartbeat may have renewed the lease between delivery and this write.
        saved = await self.repository.fail_run(
            job.id, job.run_id, error_code="worker_lost", now=now, expired_only=True
        )
        if saved is None or saved.run_id != job.run_id:
            return "superseded"
        if saved.status == "queued" or (
            saved.status == "running" and saved.stage != "publishing"
        ):
            raise RuntimeError("execution still pending")
        return saved.status

    async def _close(self, command: SkillCommand, code: str) -> str:
        saved = await self.repository.fail_run(
            UUID(command.job_id), UUID(command.run_id), error_code=code, now=utc_now()
        )
        return "superseded" if saved is None else saved.status

    async def _heartbeat(
        self, command: SkillCommand, state: _State, parent: asyncio.Task[str] | None
    ) -> None:
        while True:
            phase = "lease_check"
            try:
                async with asyncio.timeout(_HEARTBEAT_DB_TIMEOUT_SECONDS):
                    phase = "read_job"
                    job = await self.repository.get_job(UUID(command.job_id))
                    if (
                        job is None
                        or job.run_id != UUID(command.run_id)
                        or job.status in {"cancelled", "failed", "succeeded"}
                        or job.cancel_requested_at is not None
                    ):
                        state.cancel_event.set()
                        await asyncio.sleep(0)
                        if parent is not None and not state.closing:
                            parent.cancel()
                        return
                    if state.monitor is not None:
                        phase = "renew_lease"
                        await state.monitor.renew()
            except asyncio.CancelledError:
                raise
            except Exception as error:
                _log.error(
                    json.dumps(
                        {
                            "event": "skill_heartbeat_failed",
                            "exception_type": type(error).__name__,
                            "job_id": command.job_id,
                            "run_id": command.run_id,
                            "phase": phase,
                        },
                        sort_keys=True,
                    )
                )
                state.cancel_event.set()
                await asyncio.sleep(0)
                if parent is not None and not state.closing:
                    parent.cancel()
                return
            await asyncio.sleep(_HEARTBEAT_INTERVAL_SECONDS)
