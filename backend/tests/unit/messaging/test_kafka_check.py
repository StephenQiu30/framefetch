from types import SimpleNamespace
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


def test_cli_settings_and_actual_consumers_use_the_same_capacity(monkeypatch):
    from app.core.config import KafkaSettings
    from app.integrations.messaging.kafka import KafkaConsumer

    monkeypatch.setenv("SMTP_PORT", "not-an-integer")
    settings = KafkaSettings(
        _env_file=None, download_worker_threads=6, import_report_workers=3
    )
    required = check_kafka.required_partitions(settings)
    for name, topic in TOPICS.items():
        member = KafkaConsumer.for_worker(settings, name, AsyncMock())
        assert member.topic == topic
        assert member.workers == required[topic]


def broker():
    client = AsyncMock()
    client.describe_cluster.return_value = {
        "brokers": [{"node_id": 1}],
        "controller_id": 1,
        "cluster_id": "fixture",
    }
    client.describe_configs.return_value = [
        SimpleNamespace(
            resources=[
                (
                    0,
                    None,
                    4,
                    "1",
                    [
                        ("log.dirs", None),
                        ("log.dir", "/data/logs"),
                        ("metadata.log.dir", None),
                        ("default.replication.factor", "1"),
                    ],
                )
            ]
        )
    ]
    return client


async def test_topic_preparation_does_not_touch_existing_topics_and_rechecks_races():
    from app.workers.prepare_kafka_topics import prepare

    client = broker()
    required = {"video.download": 4, "framefetch.events": 1, "framefetch.cancel": 1}
    initial = [metadata("video.download", 1), metadata("other", 5)]
    complete = [
        *initial,
        metadata("framefetch.events", 1),
        metadata("framefetch.cancel", 1),
    ]
    client.describe_topics.side_effect = [initial, initial, complete, complete]
    client.create_topics.return_value = SimpleNamespace(
        topic_errors=[
            ("framefetch.events", 0, None),
            ("framefetch.cancel", 36, "private"),
        ]
    )
    assert await prepare(client, required) == ["video.download partitions=1 required=4"]
    assert client.create_topics.await_args.kwargs["validate_only"] is True
    assert await prepare(client, required, apply=True) == [
        "video.download partitions=1 required=4"
    ]
    assert client.create_topics.await_args.kwargs["validate_only"] is False
    planned = client.create_topics.await_args.args[0]
    assert [
        (item.name, item.num_partitions, item.replication_factor) for item in planned
    ] == [("framefetch.events", 1, 1), ("framefetch.cancel", 1, 1)]
    await prepare(client, required, apply=True)
    assert client.create_topics.await_count == 2
    assert not client.create_partitions.called
    assert not client.delete_topics.called


async def test_topic_validation_reports_only_safe_codes_and_fails_on_missing_receipt():
    from app.workers.prepare_kafka_topics import prepare

    client = broker()
    client.describe_topics.return_value = []
    client.create_topics.return_value = SimpleNamespace(
        topic_errors=[("a", 29, "private")]
    )
    assert await prepare(client, {"a": 1, "b": 1}) == [
        "a rejected code=29",
        "b no receipt",
    ]


@pytest.mark.parametrize("apply", [False, True])
async def test_preparation_verifies_requested_storage_before_creation(
    monkeypatch, apply
):
    from app.workers import prepare_kafka_topics as topics

    client = broker()
    client.describe_topics.return_value = []
    check = AsyncMock(return_value=["Kafka container identity mismatch"])
    monkeypatch.setattr(topics, "check_storage", check)
    assert await topics.prepare(
        client, {"framefetch.inspect": 2}, apply=apply, container="local-broker"
    ) == ["Kafka container identity mismatch"]
    check.assert_awaited_once_with(client, "local-broker")
    client.create_topics.assert_not_awaited()

    check.return_value = []
    created = metadata("framefetch.inspect", 2)
    client.describe_topics.side_effect = [[], [created]]
    client.create_topics.return_value = SimpleNamespace(
        topic_errors=[("framefetch.inspect", 0, None)]
    )
    assert not await topics.prepare(
        client, {"framefetch.inspect": 2}, apply=apply, container="local-broker"
    )
    assert check.await_count == 2
    assert client.create_topics.await_count == 1
    assert client.create_topics.await_args.kwargs["validate_only"] is not apply


@pytest.mark.parametrize(
    ("mounts", "durable"),
    [
        (["volume true /data"], True),
        (["bind true /data/logs"], True),
        (["bind true /data/log"], False),
        (["bind false /data"], False),
        (["bind true /data", "tmpfs true /data/logs"], False),
        (["volume true /var/lib/kafka/data"], False),
    ],
)
def test_mount_coverage_uses_the_nearest_writable_parent(mounts, durable):
    from app.workers.kafka_storage import durable_path

    assert durable_path("/data/logs", mounts) is durable


async def test_container_check_confirms_kraft_identity_and_checks_both_log_locations(
    monkeypatch,
):
    from app.workers import kafka_storage

    client = broker()
    configs = client.describe_configs.return_value[0].resources[0][4]
    configs[2] = ("metadata.log.dir", "/metadata")
    cluster = "fixture"

    def docker(*args):
        if args[0] == "inspect":
            return "volume true /data"
        if "readlink" in args:
            return args[-1]
        assert "cat" in args and args[-1].endswith("/meta.properties")
        return f"cluster.id={cluster}\nnode.id=1\n"

    monkeypatch.setattr(kafka_storage, "_docker", docker)
    issues = await kafka_storage.check_storage(client, "broker")
    assert len(issues) == 1 and "metadata" in issues[0]
    cluster = "another"
    assert await kafka_storage.check_storage(client, "broker") == [
        "Kafka container identity mismatch"
    ]
    with pytest.raises(ValueError):
        await kafka_storage.check_storage(client, "--help")
