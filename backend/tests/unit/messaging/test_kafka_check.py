from unittest.mock import AsyncMock

import pytest
from aiokafka.errors import GroupCoordinatorNotAvailableError, GroupLoadInProgressError
from app.core.config import Settings
from app.integrations.messaging.kafka import TOPICS
from app.workers import check_kafka


def metadata(name, count, *, leader=0, error=0):
    return {
        "topic": name,
        "error_code": error,
        "partitions": [{"leader": leader, "error_code": 0}] * count,
    }


def test_minimum_partitions_match_consumers_and_cover_quarantine(monkeypatch):
    monkeypatch.setenv("IMPORT_REPORT_WORKERS", "3")
    settings = Settings(_env_file=None, download_worker_threads=7)
    required = check_kafka.required_partitions(settings)
    assert required.keys() == set(TOPICS.values()) | {
        name + ".dead" for name in TOPICS.values()
    }
    assert required["video.download"] == 7
    assert required["framefetch.inspect"] == 2
    assert required["video.import"] == required["video.analysis-report"] == 3
    assert required["framefetch.cancel"] == required["video.download.dead"] == 1
    healthy = [metadata(name, count) for name, count in required.items()]
    assert not check_kafka.issues(required, healthy)


def test_report_missing_capacity_and_unavailable_leaders_only_for_owned_topics():
    required = {"a": 4, "b": 1, "c": 1, "d": 1, "e": 1}
    data = [
        metadata("a", 1),
        metadata("b", 1, leader=-1),
        metadata("d", 1, error=3),
        metadata("e", 1),
        metadata("foreign", 0, error=3),
    ]
    data[3]["partitions"][0]["error_code"] = 5
    assert check_kafka.issues(required, data) == [
        "a partitions=1 required=4",
        "b unavailable",
        "c missing required=1",
        "d unavailable",
        "e unavailable",
    ]


async def test_preflight_never_requests_named_topics_or_mutates_broker(monkeypatch):
    client = AsyncMock()
    client.describe_topics.return_value = []
    monkeypatch.setattr(check_kafka, "AIOKafkaAdminClient", lambda **kw: client)
    assert await check_kafka.check(Settings(_env_file=None))
    client.describe_topics.assert_awaited_once_with()
    assert [call[0] for call in client.mock_calls] == [
        "start",
        "describe_topics",
        "list_consumer_groups",
        "close",
    ]
    client.start.side_effect = TimeoutError()
    with pytest.raises(TimeoutError):
        await check_kafka.check(Settings(_env_file=None))
    assert client.close.await_count == 2


@pytest.mark.parametrize(
    "error", [GroupCoordinatorNotAvailableError, GroupLoadInProgressError]
)
async def test_visible_topics_do_not_imply_group_readiness(monkeypatch, error):
    settings = Settings(_env_file=None)
    client = AsyncMock()
    client.describe_topics.return_value = [
        metadata(topic, count)
        for topic, count in check_kafka.required_partitions(settings).items()
    ]
    client.list_consumer_groups.side_effect = error("internal group details")
    monkeypatch.setattr(check_kafka, "AIOKafkaAdminClient", lambda **kw: client)
    assert await check_kafka.check(settings) == [
        f"consumer groups unavailable ({error.__name__})"
    ]
    client.close.assert_awaited_once()
