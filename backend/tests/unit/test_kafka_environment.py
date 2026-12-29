import pytest
from app.core.config import Settings


@pytest.mark.parametrize("override", [None, "broker:9092"])
def test_kafka_brokers_are_configured_without_starting_services(monkeypatch, override):
    monkeypatch.delenv("KAFKA_BOOTSTRAP_SERVERS", raising=False)
    if override:
        monkeypatch.setenv("KAFKA_BOOTSTRAP_SERVERS", override)
    assert Settings(_env_file=None).kafka_bootstrap_servers == (
        override or "127.0.0.1:9092"
    )
