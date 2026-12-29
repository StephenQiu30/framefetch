"""Resolve I/O and atomic result publication, on Kafka delivery."""

import asyncio
from collections.abc import Callable
from datetime import datetime
from uuid import UUID

from app.integrations.messaging.envelope import EventEnvelope
from app.integrations.messaging.kafka import KafkaDelivery
from app.repositories.downloads.intent_repository import IntentRepository
from app.services.downloads.errors import (
    ApplicationError,
    ApplicationErrorCode,
    PersistenceConflict,
    PersistenceNotFound,
)
from app.services.downloads.inspect_media import InspectMedia
from app.services.downloads.intent_models import IntentSnapshot, IntentStatus
from app.services.downloads.ports import UrlCipher
from app.services.provider_failures import ProviderFailure
from app.workers.download.command import InspectionCommand, InspectionOutcome


class InspectionActivities:
    def __init__(
        self,
        repository: IntentRepository,
        inspector: InspectMedia,
        cipher: UrlCipher,
        *,
        clock: Callable[[], datetime],
    ) -> None:
        self._repository, self._inspector, self._cipher = repository, inspector, cipher
        self._clock = clock
        self._active: dict[str, asyncio.Task[InspectionOutcome]] = {}

    async def consume(self, message: KafkaDelivery) -> None:
        try:
            event = EventEnvelope.from_bytes(message.body)
            payload = event.payload
            generation = payload.get("generation")
            if (
                set(payload) != {"intent_id", "generation"}
                or payload["intent_id"] != str(event.aggregate_id)
                or type(generation) is not int
                or generation < 0
                or event.event_type
                not in {"download.intent.requested", "download.intent.cancelled"}
            ):
                raise ValueError("invalid inspection")
        except ValueError:
            await message.nack(requeue=False)
            return
        command = InspectionCommand(str(event.aggregate_id), generation)
        try:
            if event.event_type == "download.intent.cancelled":
                await self._cancel(command)
            else:
                await self._resolve(command)
        except PersistenceNotFound:
            # An intent can be deleted while its Kafka record is retained.
            # Database connectivity errors must still prevent the offset commit.
            pass
        await message.ack()

    async def _cancel(self, command: InspectionCommand) -> None:
        intent_id = UUID(command.intent_id)
        state = await self._repository.execution_state(intent_id)
        if (
            state.generation != command.generation
            or state.status != IntentStatus.CANCELLING
        ):
            return
        active = self._active.get(command.task_id)
        if active:
            active.cancel()
            await asyncio.gather(active, return_exceptions=True)
            # The running coroutine may already have confirmed Runner cleanup.
            state = await self._repository.execution_state(intent_id)
            if (
                state.generation != command.generation
                or state.status != IntentStatus.CANCELLING
            ):
                return
        await self._inspector.cancel(command.task_id)
        await self._repository.confirm_cancel(
            intent_id, command.generation, now=self._clock()
        )

    async def _resolve(self, command: InspectionCommand) -> None:
        task = self._active.get(command.task_id)
        owner = task is None
        if task is None:
            task = asyncio.create_task(self.execute(command, recover=True))
            self._active[command.task_id] = task
        try:
            if owner:
                await task
            else:
                await asyncio.shield(task)
        except asyncio.CancelledError:
            parent = asyncio.current_task()
            if parent is None or parent.cancelling():
                raise
            state = await self._repository.execution_state(UUID(command.intent_id))
            if state.status not in {
                IntentStatus.CANCELLED,
                IntentStatus.CANCELLING,
                IntentStatus.EXPIRED,
            }:
                raise
        finally:
            if owner:
                self._active.pop(command.task_id, None)

    async def execute(
        self, command: InspectionCommand, *, recover: bool = False
    ) -> InspectionOutcome:
        intent_id = UUID(command.intent_id)
        operation = await self._repository.claim(
            intent_id, command.generation, now=self._clock(), recover=recover
        )
        if operation is None:
            return outcome(await self._repository.execution_state(intent_id))
        snapshot = operation.intent
        try:
            # A Worker-only restart can leave the previous read-only call alive.
            # Its resources must be confirmed stopped before the same ID is reused.
            if operation.reclaimed:
                await self._inspector.cancel(command.task_id)
            state = await self._repository.execution_state(intent_id)
            if state.version != snapshot.version or state.status != snapshot.status:
                return outcome(state)
            try:
                url = self._cipher.decrypt(operation.url)
            except Exception:
                raise ApplicationError(
                    ApplicationErrorCode.RUNTIME_UNAVAILABLE
                ) from None
            remaining = max(
                0, min(120, (snapshot.deadline - self._clock()).total_seconds())
            )
            if remaining <= 0:
                raise TimeoutError("inspection deadline reached")
            async with asyncio.timeout(remaining):
                result = await self._inspector.prepare(
                    url,
                    snapshot.owner_hash,
                    f"intent:{snapshot.id}:{snapshot.generation}",
                    task_id=command.task_id,
                    deadline=snapshot.deadline,
                )
            return outcome(
                await self._repository.complete(snapshot, result, now=self._clock())
            )
        except asyncio.CancelledError:
            # The bound Runner must acknowledge cleanup before a terminal update.
            # Worker shutdown without an API cancel stays recoverable.
            await self._inspector.cancel(command.task_id)
            await self._repository.confirm_cancel(
                intent_id, command.generation, now=self._clock()
            )
            raise
        except (ApplicationError, TimeoutError) as exc:
            await self._inspector.cancel(command.task_id)
            code = (
                exc.code
                if isinstance(exc, ApplicationError)
                else ApplicationErrorCode.TRANSIENT
            )
            failure = (
                exc.failure if isinstance(exc, ApplicationError) else None
            ) or ProviderFailure.for_code(code.value)
            try:
                return outcome(
                    await self._repository.fail(
                        snapshot,
                        now=self._clock(),
                        reason_code=code.value,
                        failure=failure,
                    )
                )
            except PersistenceConflict:
                return outcome(await self._repository.execution_state(intent_id))
        except PersistenceConflict:
            return outcome(await self._repository.execution_state(intent_id))
        # Infrastructure errors escape into Kafka redelivery. The next attempt
        # claims a new business version and preserves the original deadline.


def outcome(snapshot: IntentSnapshot) -> InspectionOutcome:
    return InspectionOutcome(
        snapshot.status.value,
        str(snapshot.inspection_id) if snapshot.inspection_id else None,
    )
