"""Authenticated browser-origin task status WebSocket."""

from __future__ import annotations

import asyncio
from uuid import UUID

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.api.browser_origin import same_browser_origin
from app.core.errors import AppError
from app.integrations.realtime import (
    MAX_SUBSCRIPTIONS,
    RealtimeConnection,
    RealtimeConnectionLimit,
    RealtimeHub,
)
from app.repositories.task_event_store import TaskEventStore
from app.services.auth.errors import AuthError
from app.services.auth.web_sessions import WebSessionService

router = APIRouter(tags=["realtime"])


@router.websocket("/ws/tasks")
async def task_socket(websocket: WebSocket) -> None:
    settings = websocket.app.state.settings
    if not same_browser_origin(websocket, settings):
        await websocket.close(code=4403)
        return
    access_token = websocket.cookies.get(settings.auth_web_cookie_name)
    auth_service = websocket.app.state.services.web_session_service
    try:
        if auth_service is None:
            await websocket.close(code=1013)
            return
        user = await auth_service.current_user(access_token or "", touch=False)
    except AppError:
        await websocket.close(code=1013)
        return
    except AuthError:
        user = None
    if user is None:
        await websocket.close(code=4401)
        return
    hub: RealtimeHub = websocket.app.state.services.realtime_hub
    store: TaskEventStore = websocket.app.state.services.task_event_store
    try:
        connection = hub.register(user.owner_hash)
    except RealtimeConnectionLimit:
        await websocket.close(code=4429)
        return

    async def receive() -> None:
        while True:
            message = await websocket.receive_json()
            await _subscribe(websocket, connection, hub, store, message)

    tasks: list[asyncio.Task[None]] = []
    try:
        await websocket.accept()
        await _send_json(
            websocket,
            connection,
            {
                "type": "hello",
                "connection_id": str(connection.id),
                "heartbeat_seconds": settings.websocket_auth_recheck_seconds,
                "protocol_version": 1,
            },
        )
        tasks = [
            asyncio.create_task(receive()),
            asyncio.create_task(_write_events(websocket, connection)),
            asyncio.create_task(
                _monitor_session(
                    websocket,
                    connection,
                    auth_service,
                    access_token or "",
                    user,
                    settings.websocket_auth_recheck_seconds,
                )
            ),
        ]
        # A closed writer or revoked session must also stop a blocked reader.
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in done:
            task.result()
    except WebSocketDisconnect:
        pass
    except (ValueError, TypeError):
        await websocket.close(code=1008)
    finally:
        for task in tasks:
            task.cancel()
        hub.unregister(connection)
        # A concurrent server shutdown must not cancel a child's cleanup again
        # or replace the caller's cancellation with the child's cancellation.
        draining = asyncio.gather(*tasks, return_exceptions=True)
        try:
            await asyncio.shield(draining)
        except asyncio.CancelledError:
            await asyncio.shield(draining)
            raise


async def _subscribe(
    websocket: WebSocket,
    connection: RealtimeConnection,
    hub: RealtimeHub,
    store: TaskEventStore,
    message: object,
) -> None:
    if not isinstance(message, dict) or set(message) != {"type", "tasks"}:
        raise ValueError
    tasks = message["tasks"]
    action = message["type"]
    if action not in {"subscribe", "resync", "unsubscribe"} or not isinstance(
        tasks, list
    ):
        raise ValueError
    if not 1 <= len(tasks) <= MAX_SUBSCRIPTIONS:
        raise ValueError
    fields = {"task_type", "task_id"}
    if action != "unsubscribe":
        fields.add("after_version")
    for item in tasks:
        if not isinstance(item, dict) or set(item) != fields:
            raise ValueError
        task_type = item["task_type"]
        task_id = UUID(str(item["task_id"]))
        if task_type not in {"download", "analysis"}:
            raise ValueError
        if action == "unsubscribe":
            hub.unsubscribe(connection, task_type, task_id)
            continue
        after = item["after_version"]
        if type(after) is not int:
            raise ValueError
        try:
            hub.begin_subscription(connection, task_type, task_id)
        except RealtimeConnectionLimit:
            replay = None
        else:
            replay = await store.replay(
                connection.owner_hash, task_type, task_id, after
            )
        if replay is None:
            hub.unsubscribe(connection, task_type, task_id)
            await _send_json(
                websocket,
                connection,
                {
                    "type": "subscription.rejected",
                    "task_type": task_type,
                    "task_id": str(task_id),
                },
            )
            continue
        for event in replay:
            await _send_json(websocket, connection, event)
        await _send_json(
            websocket,
            connection,
            {
                "type": "subscribed",
                "task_type": task_type,
                "task_id": str(task_id),
                "version": after if not replay else replay[-1]["version"],
            },
        )
        hub.finish_subscription(connection, task_type, task_id)


async def _write_events(websocket: WebSocket, connection: RealtimeConnection) -> None:
    while True:
        event = await connection.queue.get()
        if event.get("type") == "session.invalidated":
            await websocket.close(code=4401)
            return
        if event.get("type") == "task.updated":
            key = (str(event["task_type"]), UUID(str(event["task_id"])))
            if key not in connection.subscriptions:
                continue
        await _send_json(websocket, connection, event)


async def _monitor_session(
    websocket: WebSocket,
    connection: RealtimeConnection,
    auth_service: WebSessionService,
    access_token: str,
    original_user: object,
    interval: float,
) -> None:
    original_identity = _identity(original_user)
    while True:
        await asyncio.sleep(interval)
        try:
            current = await auth_service.current_user(access_token, touch=False)
        except AppError:
            await websocket.close(code=1013)
            return
        except AuthError:
            current = None
        if current is None or _identity(current) != original_identity:
            # Only a definitive identity change closes as unauthenticated.
            await websocket.close(code=4401)
            return
        await _send_json(websocket, connection, {"type": "heartbeat"})


def _identity(user: object) -> tuple[object, object, object]:
    return (
        getattr(user, "id", None),
        getattr(user, "role", None),
        getattr(user, "owner_hash", None),
    )


async def _send_json(
    websocket: WebSocket,
    connection: RealtimeConnection,
    event: dict[str, object],
) -> None:
    async with connection.send_lock:
        if not connection.invalidated:
            await websocket.send_json(event)
