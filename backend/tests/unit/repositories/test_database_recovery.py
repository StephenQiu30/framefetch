from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from app.repositories.downloads.repository import SqlAlchemyDownloadRepository
from app.repositories.errors import LeaseConflict
from app.repositories.outbox_repository import SqlAlchemyOutboxRepository
from app.services.download_execution.models import DownloadRequested
from app.services.downloads.download_models import DownloadCreate
from app.services.downloads.inspection_models import FormatCreate, InspectionCreate
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker


@pytest.fixture
async def repository(postgres_engine: AsyncEngine) -> SqlAlchemyDownloadRepository:
    factory = async_sessionmaker(postgres_engine, expire_on_commit=False)
    yield SqlAlchemyDownloadRepository(factory)


@pytest.fixture
def outbox(postgres_engine: AsyncEngine) -> SqlAlchemyOutboxRepository:
    return SqlAlchemyOutboxRepository(
        async_sessionmaker(postgres_engine, expire_on_commit=False)
    )


async def _queued_job(repository, *, max_attempts: int = 3):
    now = datetime.now(UTC)
    inspection_id, format_id, job_id = uuid4(), uuid4(), uuid4()
    await repository.save_inspection(
        InspectionCreate(
            id=inspection_id,
            owner_hash="a" * 64,
            idempotency_key=str(uuid4()),
            request_fingerprint="e" * 64,
            url_ciphertext=b"cipher",
            url_nonce=b"nonce",
            url_key_id="primary",
            extractor_key="Youtube",
            provider_media_id="controlled",
            title="Video",
            duration_seconds=30,
            metadata={},
            expires_at=now + timedelta(minutes=15),
            formats=(
                FormatCreate(
                    id=format_id,
                    display_name="720p",
                    plan_fingerprint="b" * 64,
                    semantic_plan={"height": 720},
                    provider_hints={},
                    expires_at=now + timedelta(minutes=15),
                ),
            ),
        )
    )
    await repository.create_job(
        DownloadCreate(
            id=job_id,
            inspection_id=inspection_id,
            format_id=format_id,
            owner_hash="a" * 64,
            idempotency_key=str(uuid4()),
            request_fingerprint="c" * 64,
            semantic_plan={"height": 720},
            max_attempts=max_attempts,
        ),
        now=now,
    )
    return job_id, now


async def test_expired_outbox_owner_cannot_settle_even_before_reclaim(
    repository, outbox
):
    _, now = await _queued_job(repository)
    lease = timedelta(seconds=30)
    (item,) = await outbox.claim_outbox("first", now, lease)
    expired = now + lease
    assert not await outbox.mark_outbox_published(item.id, "first", expired)
    assert not await outbox.mark_outbox_failed(
        item.id, "first", expired, "timeout", expired + lease
    )
    (reclaimed,) = await outbox.claim_outbox("next", expired, lease)
    assert reclaimed.id == item.id
    assert await outbox.mark_outbox_published(item.id, "next", expired)


@pytest.mark.asyncio
async def test_stale_queued_job_is_republished_without_changing_identity(
    repository,
    outbox,
) -> None:
    job_id, now = await _queued_job(repository)
    initial = await outbox.claim_outbox(
        "publisher", now, timedelta(seconds=30), limit=10
    )
    assert await repository.recover_stale_queued(now, now, limit=10) == ()
    assert await outbox.mark_outbox_published(initial[0].id, "publisher", now)

    assert await repository.recover_stale_queued(
        now + timedelta(seconds=59), now, limit=10
    ) == (job_id,)
    recovered = await outbox.claim_outbox(
        "publisher",
        now + timedelta(seconds=59),
        timedelta(seconds=30),
        limit=10,
    )
    assert len(recovered) == 1
    assert recovered[0].aggregate_id == job_id
    assert recovered[0].payload["version"] == 0
    assert (await repository.get_job(job_id)).version == 0
    failed_at = now + timedelta(seconds=60)
    assert await outbox.mark_outbox_failed(
        recovered[0].id,
        "publisher",
        failed_at,
        "timeout",
        failed_at + timedelta(minutes=1),
    )
    assert await repository.recover_stale_queued(failed_at, failed_at, limit=10) == ()


@pytest.mark.asyncio
async def test_active_workspace_task_ids_only_tracks_live_download_leases(
    repository,
) -> None:
    job_id, now = await _queued_job(repository)

    assert await repository.active_workspace_task_ids(now) == frozenset()

    await repository.claim_job(
        DownloadRequested(job_id, 0, 0), "worker", now, timedelta(seconds=30)
    )
    assert await repository.active_workspace_task_ids(now) == {
        f"download_{job_id.hex}_1"
    }

    recovered_at = now + timedelta(seconds=31)
    await repository.reclaim_stale(recovered_at)
    assert await repository.active_workspace_task_ids(recovered_at) == frozenset()


@pytest.mark.asyncio
async def test_stale_lease_is_requeued_with_a_new_outbox_event(
    repository, outbox
) -> None:
    job_id, now = await _queued_job(repository)
    initial = await outbox.claim_outbox(
        "publisher", now, timedelta(seconds=30), limit=10
    )
    assert len(initial) == 1
    assert await outbox.mark_outbox_published(initial[0].id, "publisher", now)
    await repository.claim_job(
        DownloadRequested(job_id, 0, 0), "dead-worker", now, timedelta(seconds=30)
    )

    reclaimed = await repository.reclaim_stale(now + timedelta(seconds=31), limit=10)
    assert reclaimed == (job_id,)
    assert (await repository.get_job(job_id)).status == "retry_wait"
    assert await repository.release_ready_retries(
        now + timedelta(seconds=31), limit=10
    ) == (job_id,)
    assert (await repository.get_job(job_id)).status == "queued"

    events = await outbox.claim_outbox(
        "publisher", now + timedelta(seconds=31), timedelta(seconds=30), limit=10
    )
    assert len(events) == 1
    assert all(event.event_type == "download.requested" for event in events)

    first = events[0]
    assert first.payload["attempt"] == 1
    assert first.publish_attempts == 1
    assert await outbox.mark_outbox_failed(
        first.id,
        "publisher",
        now + timedelta(seconds=32),
        "broker unavailable",
        now + timedelta(seconds=40),
    )
    retried = await outbox.claim_outbox(
        "publisher", now + timedelta(seconds=41), timedelta(seconds=30), limit=10
    )
    failed_event = next(item for item in retried if item.id == first.id)
    assert failed_event.publish_attempts == 2
    assert await outbox.mark_outbox_published(
        failed_event.id, "publisher", now + timedelta(seconds=42)
    )
    # A delayed delivery from the old attempt, or a wrong version of the
    # current one, must not acquire the new lease.
    for stale in (
        DownloadRequested(job_id, 0, 0),
        DownloadRequested(job_id, 0, first.payload["version"]),
        DownloadRequested(job_id, first.payload["attempt"], 0),
    ):
        assert (
            await repository.claim_job(
                stale,
                "stale-worker",
                now + timedelta(seconds=43),
                timedelta(seconds=30),
            )
            is None
        )
    next_attempt = await repository.claim_job(
        DownloadRequested(job_id, first.payload["attempt"], first.payload["version"]),
        "worker-after-retry",
        now + timedelta(seconds=43),
        timedelta(seconds=30),
    )
    assert next_attempt is not None and next_attempt.attempt == 2


@pytest.mark.asyncio
async def test_stale_last_attempt_fails_without_requeue(repository) -> None:
    job_id, now = await _queued_job(repository, max_attempts=1)
    await repository.claim_job(
        DownloadRequested(job_id, 0, 0), "dead-worker", now, timedelta(seconds=30)
    )

    assert await repository.reclaim_stale(now + timedelta(seconds=31), limit=10) == (
        job_id,
    )
    job = await repository.get_job(job_id)
    assert (job.status, job.error_code) == ("failed", "worker_lost")


@pytest.mark.asyncio
async def test_retryable_failure_waits_before_outbox_release(repository) -> None:
    job_id, now = await _queued_job(repository)
    await repository.claim_job(
        DownloadRequested(job_id, 0, 0), "worker", now, timedelta(seconds=30)
    )
    retry_at = now + timedelta(seconds=20)

    failed = await repository.complete_failure(
        job_id,
        "worker",
        1,
        error_code="storage_unavailable",
        error_message="temporary storage failure",
        retryable=True,
        now=now + timedelta(seconds=1),
        retry_at=retry_at,
    )
    assert (failed.status, failed.retry_at) == ("retry_wait", retry_at)
    assert (
        await repository.release_ready_retries(
            retry_at - timedelta(seconds=1), limit=10
        )
        == ()
    )
    assert await repository.release_ready_retries(retry_at, limit=10) == (job_id,)
    assert (await repository.get_job(job_id)).status == "queued"


async def test_restarted_worker_recovers_durable_job_and_fences_old_attempt(
    postgres_engine: AsyncEngine, repository
) -> None:
    job_id, now = await _queued_job(repository)
    await repository.claim_job(
        DownloadRequested(job_id, 0, 0), "before-restart", now, timedelta(seconds=30)
    )
    restarted = SqlAlchemyDownloadRepository(
        async_sessionmaker(postgres_engine, expire_on_commit=False)
    )
    recovered_at = now + timedelta(seconds=31)
    assert await restarted.reclaim_stale(recovered_at) == (job_id,)
    assert await restarted.release_ready_retries(recovered_at) == (job_id,)
    released = await restarted.get_job(job_id)
    claimed = await restarted.claim_job(
        DownloadRequested(job_id, released.attempt, released.version),
        "after-restart",
        recovered_at,
        timedelta(seconds=30),
    )
    assert claimed is not None and claimed.attempt == 2
    assert (
        await restarted.claim_job(
            DownloadRequested(job_id, released.attempt, released.version),
            "duplicate-worker",
            recovered_at,
            timedelta(seconds=30),
        )
        is None
    )
    with pytest.raises(LeaseConflict):
        await repository.complete_failure(
            job_id,
            "before-restart",
            1,
            error_code="cancelled",
            error_message="late response",
            retryable=False,
            now=recovered_at,
        )
    current = await restarted.get_job(job_id)
    assert current.status == "running" and current.lease_owner == "after-restart"
