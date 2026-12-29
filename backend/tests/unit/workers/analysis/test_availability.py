import asyncio
from functools import partial
from unittest.mock import AsyncMock, Mock

import pytest
from app.core.config import Settings
from app.integrations.messaging import kafka
from app.workers.analysis import main
from app.workers.heartbeat import WorkerHeartbeat
from cryptography.fernet import Fernet


@pytest.mark.parametrize("enabled,with_key", [(False, True), (True, False)])
async def test_optional_worker_opens_no_connections_when_unavailable(
    monkeypatch, enabled, with_key
):
    settings = Settings(
        _env_file=None,
        service_role="analysis-worker",
        analysis_enabled=enabled,
        ai_provider_encryption_key=Fernet.generate_key().decode() if with_key else "",
    )
    monkeypatch.setattr(main, "install_signal_handlers", lambda stop: stop.set())
    monkeypatch.setattr(
        main, "build_runtime", lambda _: pytest.fail("disabled role built clients")
    )
    await asyncio.wait_for(main.run(settings), timeout=2)


async def test_unassigned_and_disconnected_members_cannot_advertise_work(monkeypatch):
    stop = asyncio.Event()
    consume = kafka.KafkaConsumer("unused", "analysis.requested", AsyncMock())
    registry = AsyncMock()
    heartbeat = WorkerHeartbeat(
        register=partial(registry.heartbeat, "worker"),
        unregister=partial(registry.unregister, "worker"),
        interval=1,
        ready=lambda: consume.assigned,
    )
    member = Mock(start=AsyncMock(), stop=AsyncMock())
    monkeypatch.setattr(kafka, "new_consumer", lambda *args: member)
    await heartbeat.tick()
    registry.heartbeat.assert_not_awaited()
    registry.unregister.assert_not_awaited()

    async def poll(**kwargs):
        member.assignment.return_value = {1}
        await heartbeat.tick()
        registry.heartbeat.assert_awaited_once()
        member.assignment.return_value = set()
        await heartbeat.tick()
        await heartbeat.tick()
        registry.unregister.assert_awaited_once_with("worker")
        member.assignment.return_value = {1}
        await heartbeat.tick()
        assert registry.heartbeat.await_count == 2
        raise RuntimeError("disconnected")

    member.getmany = poll
    with pytest.raises(RuntimeError, match="disconnected"):
        await consume._member(stop)
    assert not consume.assigned
    member.stop.assert_awaited_once()
    await heartbeat.tick()
    await heartbeat.close()
    assert registry.unregister.await_count == 2


async def test_uncertain_heartbeat_is_cleaned_up_and_unregistration_is_retried():
    registry = AsyncMock()
    registry.heartbeat.side_effect = RuntimeError("lost reply")
    registry.unregister.side_effect = [RuntimeError("offline"), None]
    heartbeat = WorkerHeartbeat(
        register=partial(registry.heartbeat, "worker"),
        unregister=partial(registry.unregister, "worker"),
        interval=1,
        ready=lambda: True,
    )
    with pytest.raises(RuntimeError, match="lost reply"):
        await heartbeat.tick()
    with pytest.raises(RuntimeError, match="offline"):
        await heartbeat.close()
    await heartbeat.close()
    await heartbeat.close()
    assert registry.unregister.await_count == 2
