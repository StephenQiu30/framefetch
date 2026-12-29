"""Kafka tests reuse a configured broker and isolated test topics."""

import os

import pytest


@pytest.fixture
def kafka_brokers():
    brokers = os.getenv("TEST_KAFKA_BOOTSTRAP_SERVERS")
    if not brokers:
        pytest.skip("TEST_KAFKA_BOOTSTRAP_SERVERS not set")
    return brokers
