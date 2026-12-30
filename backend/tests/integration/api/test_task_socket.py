from __future__ import annotations

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import UUID, uuid4

import pytest
from app.api.browser_origin import same_browser_origin
from app.api.routes.task_socket import _subscribe, task_socket
from app.core.config import Settings
from app.integrations.realtime import RealtimeConnectionLimit, RealtimeHub
from app.main import create_app
from fastapi.testclient import TestClient
from starlette.requests import HTTPConnection
from starlette.websockets import WebSocketDisconnect

TASK_ID = UUID("55555555-5555-4555-8555-555555555555")


async def test_handshake_disconnect_releases_the_owner_slot(monkeypatch):
    hub = RealtimeHub(max_per_owner=1)
    app = create_app(Settings(app_env="test"))
    app.state.services.web_session_service = FakeAuth()
    app.state.services.realtime_hub = hub
    app.state.services.task_event_store = FakeStore()

    async def interrupted():
        raise WebSocketDisconnect()

    socket = SimpleNamespace(
        app=app,
        cookies={"video_web_session": "valid"},
        accept=interrupted,
    )
    monkeypatch.setattr(
        "app.api.routes.task_socket.same_browser_origin", lambda *_: True
    )
    try:
        await task_socket(socket)
    except WebSocketDisconnect:
        pass
    hub.unregister(hub.register("a" * 64))


async def test_session_revocation_wins_over_saturated_progress_queue():
    hub = RealtimeHub()
    connection = hub.register("owner")
    hub.begin_subscription(connection, "analysis", TASK_ID)
    hub.finish_subscription(connection, "analysis", TASK_ID)
    update = {"type": "task.updated", "task_type": "analysis", "task_id": str(TASK_ID)}
    for _ in range(connection.queue.maxsize):
        await hub.publish(update)
    hub.invalidate_owner("owner")
    await hub.publish(update)
    assert connection.queue.get_nowait() == {"type": "session.invalidated"}
    assert connection.queue.empty()


@pytest.mark.parametrize("full", [False, True])
async def test_rejected_subscription_only_identifies_the_requested_task(full):
    hub = RealtimeHub()
    connection = hub.register("a" * 64)
    if full:
        for _ in range(32):
            hub.begin_subscription(connection, "analysis", uuid4())
    task_id = TASK_ID if full else uuid4()
    replies: list[dict] = []

    async def record(message):
        replies.append(message)

    await _subscribe(
        SimpleNamespace(send_json=record),
        connection,
        hub,
        FakeStore(),
        {
            "type": "subscribe",
            "tasks": [
                {"task_type": "download", "task_id": str(task_id), "after_version": 0}
            ],
        },
    )
    assert replies == [
        {
            "type": "subscription.rejected",
            "task_type": "download",
            "task_id": str(task_id),
        }
    ]
    assert ("download", task_id) not in connection.subscriptions
    hub.unregister(connection)


async def test_unsubscribe_releases_capacity_and_stops_buffered_updates():
    hub = RealtimeHub()
    connection = hub.register("owner")
    hub.begin_subscription(connection, "download", TASK_ID)
    for _ in range(31):
        hub.begin_subscription(connection, "analysis", uuid4())
    hub.begin_subscription(connection, "download", TASK_ID)
    with pytest.raises(RealtimeConnectionLimit):
        hub.begin_subscription(connection, "analysis", uuid4())
    update = {"type": "task.updated", "task_type": "download", "task_id": str(TASK_ID)}
    await hub.publish(update)
    await _subscribe(
        None,
        connection,
        hub,
        None,
        {
            "type": "unsubscribe",
            "tasks": [{"task_type": "download", "task_id": str(TASK_ID)}],
        },
    )
    hub.finish_subscription(connection, "download", TASK_ID)
    await hub.publish(update)
    assert connection.queue.empty()
    assert ("download", TASK_ID) not in connection.subscriptions
    assert ("download", TASK_ID) not in connection.recovering
    hub.begin_subscription(connection, "analysis", uuid4())
    hub.unregister(connection)
    assert not connection.subscriptions and not connection.recovering


async def test_writer_failure_ends_an_idle_connection_and_releases_the_owner(
    monkeypatch,
):
    hub = RealtimeHub(max_per_owner=1)
    app = create_app(Settings(app_env="test"))
    app.state.services.web_session_service = FakeAuth()
    app.state.services.realtime_hub = hub
    app.state.services.task_event_store = FakeStore()
    aborted = asyncio.Event()

    async def accept():
        pass

    async def send(message):
        if message["type"] == "hello":
            hub.invalidate_owner("a" * 64)

    async def receive():
        try:
            await asyncio.Event().wait()
        finally:
            aborted.set()

    async def close(code):
        assert code == 4401
        raise WebSocketDisconnect(code=code)

    socket = SimpleNamespace(
        app=app,
        cookies={"video_web_session": "valid"},
        accept=accept,
        send_json=send,
        receive_json=receive,
        close=close,
    )
    monkeypatch.setattr(
        "app.api.routes.task_socket.same_browser_origin", lambda *_: True
    )
    await asyncio.wait_for(task_socket(socket), timeout=1)
    assert aborted.is_set()
    hub.unregister(hub.register("a" * 64))


async def test_shutdown_during_disconnect_does_not_cancel_reader_cleanup(monkeypatch):
    app = create_app(Settings(app_env="test"))
    hub = RealtimeHub(max_per_owner=1)
    app.state.services.web_session_service = FakeAuth()
    app.state.services.realtime_hub = hub
    app.state.services.task_event_store = FakeStore()
    reader_started = asyncio.Event()
    releasing = asyncio.Event()
    finish_release = asyncio.Event()
    released = asyncio.Event()

    async def receive():
        reader_started.set()
        try:
            await asyncio.Event().wait()
        finally:
            releasing.set()
            await finish_release.wait()
            released.set()

    async def stop_writer(*_):
        await reader_started.wait()

    socket = SimpleNamespace(
        app=app,
        cookies={"video_web_session": "valid"},
        accept=AsyncMock(),
        send_json=AsyncMock(),
        receive_json=receive,
    )
    monkeypatch.setattr(
        "app.api.routes.task_socket.same_browser_origin", lambda *_: True
    )
    monkeypatch.setattr("app.api.routes.task_socket._write_events", stop_writer)
    async with asyncio.timeout(2):
        handler = asyncio.create_task(task_socket(socket))
        await releasing.wait()
        handler.cancel("server shutdown")
        await asyncio.sleep(0)
        finish_release.set()
        with pytest.raises(asyncio.CancelledError, match="server shutdown"):
            await handler
        assert released.is_set()
        hub.unregister(hub.register("a" * 64))


class FakeAuth:
    async def current_user(self, token: str, *, touch: bool):
        assert touch is False
        return SimpleNamespace(owner_hash="a" * 64) if token == "valid" else None


class FakeStore:
    async def replay(self, owner, task_type, task_id, after_version):
        if owner != "a" * 64 or task_id != TASK_ID:
            return None
        return (
            {
                "type": "task.updated",
                "event_id": "66666666-6666-4666-8666-666666666666",
                "task_type": task_type,
                "task_id": str(task_id),
                "version": after_version + 1,
                "status": "running",
            },
        )


class RacingStore(FakeStore):
    def __init__(self, hub: RealtimeHub) -> None:
        self.hub = hub

    async def replay(self, owner, task_type, task_id, after_version):
        replay = await super().replay(owner, task_type, task_id, after_version)
        await self.hub.publish(
            {
                "type": "task.updated",
                "event_id": "77777777-7777-4777-8777-777777777777",
                "task_type": task_type,
                "task_id": str(task_id),
                "version": after_version + 2,
                "status": "succeeded",
            }
        )
        return replay


def test_socket_auth_replay_and_subscription(tmp_path) -> None:
    app = create_app(Settings(app_env="test"))
    app.state.services.web_session_service = FakeAuth()
    app.state.services.realtime_hub = RealtimeHub()
    app.state.services.task_event_store = FakeStore()
    client = TestClient(app)
    client.cookies.set("video_web_session", "valid")

    with client.websocket_connect(
        "/api/ws/tasks", headers={"origin": "http://testserver"}
    ) as socket:
        assert socket.receive_json()["protocol_version"] == 1
        socket.send_json(
            {
                "type": "subscribe",
                "tasks": [
                    {
                        "task_type": "analysis",
                        "task_id": str(TASK_ID),
                        "after_version": 3,
                    }
                ],
            }
        )
        assert socket.receive_json()["version"] == 4
        assert socket.receive_json()["type"] == "subscribed"


@pytest.mark.parametrize(
    ("origin", "host", "forwarded", "peer", "expected"),
    [
        ("https://frontend.example", "api:8111", "frontend.example", "127.0.0.1", True),
        ("https://evil.example", "api:8111", "evil.example", "198.51.100.1", False),
        ("http://127.0.0.1:8101", "127.0.0.1:8111", None, "127.0.0.1", False),
        ("http://testserver", "testserver", None, "127.0.0.1", True),
        (None, "testserver", None, "127.0.0.1", False),
    ],
)
def test_socket_exact_origin(origin, host, forwarded, peer, expected):
    headers = {"host": host}
    if origin is not None:
        headers["origin"] = origin
    if forwarded:
        headers.update({"x-forwarded-host": forwarded, "x-forwarded-proto": "https"})
    socket = HTTPConnection(
        {
            "type": "websocket",
            "scheme": "ws",
            "path": "/api/ws/tasks",
            "client": (peer, 1000),
            "headers": [(k.encode(), v.encode()) for k, v in headers.items()],
        }
    )
    assert same_browser_origin(socket, Settings(app_env="test")) is expected


def test_socket_rejects_missing_cookie(tmp_path) -> None:
    app = create_app(Settings(app_env="test"))
    app.state.services.web_session_service = FakeAuth()
    with TestClient(app) as client:
        with pytest.raises(WebSocketDisconnect) as caught:
            with client.websocket_connect(
                "/api/ws/tasks", headers={"origin": "http://testserver"}
            ):
                pass
    assert caught.value.code == 4401


def test_socket_buffers_events_during_replay_takeover(tmp_path) -> None:
    app = create_app(Settings(app_env="test"))
    app.state.services.web_session_service = FakeAuth()
    hub = RealtimeHub()
    app.state.services.realtime_hub = hub
    app.state.services.task_event_store = RacingStore(hub)
    client = TestClient(app)
    client.cookies.set("video_web_session", "valid")

    with client.websocket_connect(
        "/api/ws/tasks", headers={"origin": "http://testserver"}
    ) as socket:
        socket.receive_json()
        socket.send_json(
            {
                "type": "subscribe",
                "tasks": [
                    {
                        "task_type": "analysis",
                        "task_id": str(TASK_ID),
                        "after_version": 3,
                    }
                ],
            }
        )
        assert socket.receive_json()["version"] == 4
        assert socket.receive_json()["type"] == "subscribed"
        assert socket.receive_json()["version"] == 5


def test_socket_enforces_owner_connection_limit(tmp_path) -> None:
    app = create_app(Settings(app_env="test"))
    app.state.services.web_session_service = FakeAuth()
    app.state.services.realtime_hub = RealtimeHub(max_connections=2, max_per_owner=1)
    app.state.services.task_event_store = FakeStore()
    headers = {"origin": "http://testserver"}
    with TestClient(app) as client:
        client.cookies.set("video_web_session", "valid")
        with client.websocket_connect("/api/ws/tasks", headers=headers) as first:
            assert first.receive_json()["type"] == "hello"
            with pytest.raises(WebSocketDisconnect) as caught:
                with client.websocket_connect("/api/ws/tasks", headers=headers):
                    pass
            assert caught.value.code == 4429
        with client.websocket_connect("/api/ws/tasks", headers=headers) as replacement:
            assert replacement.receive_json()["type"] == "hello"


def test_socket_closes_when_owner_session_is_invalidated(tmp_path) -> None:
    app = create_app(Settings(app_env="test"))
    app.state.services.web_session_service = FakeAuth()
    hub = RealtimeHub()
    app.state.services.realtime_hub = hub
    app.state.services.task_event_store = FakeStore()
    client = TestClient(app)
    client.cookies.set("video_web_session", "valid")

    with client.websocket_connect(
        "/api/ws/tasks", headers={"origin": "http://testserver"}
    ) as socket:
        socket.receive_json()
        hub.invalidate_owner("a" * 64)
        with pytest.raises(WebSocketDisconnect) as caught:
            socket.receive_json()
        assert caught.value.code == 4401


@pytest.mark.parametrize("unavailable", [True, False])
def test_socket_monitor_distinguishes_dependency_outage_from_revocation(unavailable):
    from app.core.errors import AppError
    from app.services.auth.errors import AuthError, AuthErrorCode

    class ChangingAuth(FakeAuth):
        def __init__(self):
            self.first = True

        async def current_user(self, token, *, touch):
            assert touch is False
            if self.first:
                self.first = False
                return SimpleNamespace(owner_hash="a" * 64)
            if unavailable:
                raise AppError(
                    status=503,
                    code="service_unavailable",
                    title="Unavailable",
                    detail="Retry",
                )
            raise AuthError(AuthErrorCode.UNAUTHENTICATED)

    app = create_app(Settings(app_env="test", websocket_auth_recheck_seconds=1))
    app.state.services.web_session_service = ChangingAuth()
    app.state.services.realtime_hub = RealtimeHub()
    app.state.services.task_event_store = FakeStore()
    with TestClient(app) as client:
        client.cookies.set("video_web_session", "valid")
        with client.websocket_connect(
            "/api/ws/tasks", headers={"origin": "http://testserver"}
        ) as socket:
            hello = socket.receive_json()
            assert hello["type"] == "hello"
            assert hello["heartbeat_seconds"] == 1
            with pytest.raises(WebSocketDisconnect) as caught:
                socket.receive_json()
            assert caught.value.code == (1013 if unavailable else 4401)
