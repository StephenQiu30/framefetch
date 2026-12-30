"""Explicit, disposable configuration for construction-only tests."""

import secrets

import pytest
from cryptography.fernet import Fernet


@pytest.fixture
def offline_database(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql+asyncpg://offline.invalid/test")


@pytest.fixture
def offline_api(offline_database: None, monkeypatch: pytest.MonkeyPatch) -> None:
    for name in (
        "MINIO_ACCESS_KEY",
        "MINIO_SECRET_KEY",
        "AUTH_JWT_SECRET",
        "AUTH_BOOTSTRAP_ADMIN_SECRET",
        "METRICS_ACCESS_KEY",
        "RUNNER_HMAC_SECRET",
        "REQUEST_FINGERPRINT_SECRET",
    ):
        monkeypatch.setenv(name, secrets.token_urlsafe(32))
    monkeypatch.setenv("URL_ENCRYPTION_KEY", Fernet.generate_key().decode())
    monkeypatch.delenv("AI_PROVIDER_ENCRYPTION_KEY", raising=False)
