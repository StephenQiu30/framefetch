"""Bounded WebSocket fan-out fed by a per-process Kafka consumer group."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from uuid import UUID, uuid4

from app.integrations.messaging.envelope import EventEnvelope, EventEnvelopeError
from app.integrations.messaging.kafka import KafkaConsumer, KafkaDelivery

MAX_SUBSCRIPTIONS = 32


@dataclass(slots=True, eq=False)
class RealtimeConnection:
    owner_hash: str
    id: UUID = field(default_factory=uuid4)
    queue: asyncio.Queue[dict[str, object]] = field(
        default_factory=lambda: asyncio.Queue(maxsize=64)
    )
    subscriptions: set[tuple[str, UUID]] = field(default_factory=set)
    recovering: dict[tuple[str, UUID], list[dict[str, object]]] = field(
        default_factory=dict
    )
    send_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    invalidated: bool = False


class RealtimeConnectionLimit(RuntimeError):
    """The gateway or owner connection budget is exhausted."""


class RealtimeHub:
    def __init__(self, *, max_connections: int = 1000, max_per_owner: int = 4) -> None:
        self._max_connections = max_connections
        self._max_per_owner = max_per_owner
        self._connections: set[RealtimeConnection] = set()
        self._subscribers: dict[tuple[str, UUID], set[RealtimeConnection]] = {}

    def register(self, owner_hash: str) -> RealtimeConnection:
        owner_connections = sum(
            connection.owner_hash == owner_hash for connection in self._connections
        )
        if (
            len(self._connections) >= self._max_connections
            or owner_connections >= self._max_per_owner
        ):
            raise RealtimeConnectionLimit("realtime connection limit reached")
        connection = RealtimeConnection(owner_hash)
        self._connections.add(connection)
        return connection

    def unregister(self, connection: RealtimeConnection) -> None:
        self._connections.discard(connection)
        for key in tuple(connection.subscriptions):
            self.unsubscribe(connection, *key)

    def invalidate_owner(self, owner_hash: str) -> None:
        for connection in tuple(self._connections):
            if connection.owner_hash == owner_hash:
                connection.invalidated = True
                # A slow browser may discard progress, never a revocation.
                while not connection.queue.empty():
                    connection.queue.get_nowait()
                connection.queue.put_nowait({"type": "session.invalidated"})

    def begin_subscription(
        self, connection: RealtimeConnection, task_type: str, task_id: UUID
    ) -> None:
        key = (task_type, task_id)
        if (
            key not in connection.subscriptions
            and len(connection.subscriptions) >= MAX_SUBSCRIPTIONS
        ):
            raise RealtimeConnectionLimit("task subscription limit reached")
        connection.subscriptions.add(key)
        self._subscribers.setdefault(key, set()).add(connection)
        connection.recovering[key] = []

    def finish_subscription(
        self, connection: RealtimeConnection, task_type: str, task_id: UUID
    ) -> None:
        key = (task_type, task_id)
        buffered = connection.recovering.pop(key, [])
        for event in sorted(buffered, key=self._event_version):
            self._enqueue(connection, event)

    def unsubscribe(
        self, connection: RealtimeConnection, task_type: str, task_id: UUID
    ) -> None:
        key = (task_type, task_id)
        connection.recovering.pop(key, None)
        connection.subscriptions.discard(key)
        subscribers = self._subscribers.get(key)
        if subscribers is not None:
            subscribers.discard(connection)
            if not subscribers:
                del self._subscribers[key]

    async def publish(self, event: dict[str, object]) -> None:
        try:
            key = (str(event["task_type"]), UUID(str(event["task_id"])))
        except (KeyError, ValueError):
            return
        for connection in self._subscribers.get(key, ()):
            if connection.invalidated:
                continue
            if key in connection.recovering:
                buffered = connection.recovering[key]
                if len(buffered) < 64:
                    buffered.append(event)
                else:
                    connection.recovering[key] = [
                        {"type": "resync.required", "reason": "recovery_overflow"}
                    ]
                continue
            self._enqueue(connection, event)

    @staticmethod
    def _event_version(event: dict[str, object]) -> int:
        value = event.get("version")
        return value if type(value) is int else -1

    @staticmethod
    def _enqueue(connection: RealtimeConnection, event: dict[str, object]) -> None:
        if connection.invalidated:
            return
        try:
            connection.queue.put_nowait(event)
        except asyncio.QueueFull:
            while not connection.queue.empty():
                connection.queue.get_nowait()
            connection.queue.put_nowait(
                {"type": "resync.required", "reason": "slow_consumer"}
            )


class KafkaRealtimeConsumer:
    def __init__(self, brokers: str, hub: RealtimeHub) -> None:
        self._hub = hub
        self._consumer = KafkaConsumer(
            brokers, "task.state.changed", self._consume, broadcast=True
        )
        self._task: asyncio.Task[None] | None = None

    async def start(self) -> None:
        self._task = asyncio.create_task(self._consumer.run(asyncio.Event()))

    async def close(self) -> None:
        if self._task:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)

    async def _consume(self, message: KafkaDelivery) -> None:
        try:
            envelope = EventEnvelope.from_bytes(message.body)
            if envelope.event_type != "task.state.changed":
                raise EventEnvelopeError("unexpected realtime event")
            event: dict[str, object] = {
                "type": "task.updated",
                "event_id": str(envelope.event_id),
                **envelope.payload,
            }
            await self._hub.publish(event)
        except (EventEnvelopeError, TypeError, ValueError):
            await message.nack(requeue=False)
            return
        await message.ack()
