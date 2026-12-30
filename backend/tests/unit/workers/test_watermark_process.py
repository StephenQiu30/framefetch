import asyncio
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from app.workers.watermark import execute_process
from tests.process_helpers import process_exists


@pytest.mark.parametrize("assigned", [False, True])
async def test_watermark_heartbeat_requires_assignment_and_recovery_is_independent(
    monkeypatch, tmp_path, assigned
):
    from app.workers import watermark

    args = SimpleNamespace(
        python=Path(sys.executable),
        vsr_root=tmp_path,
        model=tmp_path,
        detector=tmp_path,
        device="cpu",
    )
    repo = AsyncMock()
    engine = AsyncMock()
    recovered = asyncio.Event()
    attempts = 0

    async def recover():
        nonlocal attempts
        attempts += 1
        if assigned and attempts == 1:
            raise RuntimeError("transient cleanup failure")
        recovered.set()
        return []

    repo.recover.side_effect = recover

    async def consume(stop):
        await recovered.wait()
        stop.set()

    consumer = SimpleNamespace(assigned=assigned, run=AsyncMock(side_effect=consume))
    repository = Mock(return_value=repo)
    monkeypatch.setenv("MINIO_BUCKET", "custom-derivatives")
    monkeypatch.setattr(watermark, "execute_process", AsyncMock())
    monkeypatch.setattr(watermark, "create_engine", lambda _: engine)
    monkeypatch.setattr(watermark, "create_session_factory", lambda _: None)
    monkeypatch.setattr(watermark, "WatermarkRepository", repository)
    monkeypatch.setattr(watermark, "MinioObjectStorage", lambda _: Mock())
    monkeypatch.setattr(watermark, "install_signal_handlers", lambda _: None)
    monkeypatch.setattr(watermark.KafkaConsumer, "for_worker", lambda *_: consumer)
    await asyncio.wait_for(watermark.serve(args), timeout=5)
    repository.assert_called_once_with(None, bucket="custom-derivatives")
    assert attempts == (2 if assigned else 1)
    consumer.run.assert_awaited_once()
    if assigned:
        repo.heartbeat_worker.assert_awaited_once()
        repo.offline.assert_awaited_once_with(repo.heartbeat_worker.await_args.args[0])
    else:
        repo.heartbeat_worker.assert_not_awaited()
        repo.offline.assert_not_awaited()
    engine.dispose.assert_awaited_once()


async def test_processing_does_not_inherit_worker_environment(monkeypatch):
    monkeypatch.setenv("FRAMEFETCH_TEST_PARENT_ONLY", "1")
    await execute_process(
        [
            sys.executable,
            "-c",
            "import os; assert 'FRAMEFETCH_TEST_PARENT_ONLY' not in os.environ",
        ]
    )


async def test_cancel_reaps_actual_process_group_before_return(tmp_path: Path):
    marker = tmp_path / "pid"
    cancelled = asyncio.Event()
    code = (
        "import os,time,pathlib; "
        "pathlib.Path(__import__('sys').argv[1]).write_text(str(os.getpid())); "
        "time.sleep(30)"
    )
    task = asyncio.create_task(
        execute_process([sys.executable, "-c", code, str(marker)], cancelled=cancelled)
    )
    for _ in range(100):
        if marker.exists():
            break
        await asyncio.sleep(0.01)
    assert marker.exists()
    pid = int(marker.read_text())
    assert process_exists(pid)
    cancelled.set()
    with pytest.raises(RuntimeError):
        await asyncio.wait_for(task, timeout=3)
    assert not process_exists(pid)


async def test_nonzero_and_timeout_are_failures():
    with pytest.raises(RuntimeError):
        await execute_process([sys.executable, "-c", "raise SystemExit(2)"])
    with pytest.raises(RuntimeError):
        await execute_process(
            [sys.executable, "-c", "import time;time.sleep(30)"], timeout=0.05
        )


async def test_cancelling_upload_waits_for_storage_before_cleanup():
    from app.workers.watermark import settle_storage

    started, finish = asyncio.Event(), asyncio.Event()
    completed = []

    async def upload():
        started.set()
        await finish.wait()
        completed.append("uploaded")

    task = asyncio.create_task(settle_storage(upload()))
    await started.wait()
    task.cancel()
    await asyncio.sleep(0)
    assert not task.done()
    finish.set()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert completed == ["uploaded"]
