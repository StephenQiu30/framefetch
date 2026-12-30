import re
from pathlib import Path

import pytest
from app.core.config import Settings
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[3]
CREDENTIALS = {
    "POSTGRES_PASSWORD",
    "MINIO_ACCESS_KEY",
    "MINIO_SECRET_KEY",
    "METRICS_ACCESS_KEY",
    "AUTH_JWT_SECRET",
    "AUTH_BOOTSTRAP_ADMIN_SECRET",
    "REQUEST_FINGERPRINT_SECRET",
    "RUNNER_HMAC_SECRET",
    "URL_ENCRYPTION_KEY",
    "AI_PROVIDER_ENCRYPTION_KEY",
}


def test_templates_and_compose_have_no_credential_defaults():
    for name in (".env.example", ".env.prod.example"):
        template = dotenv_values(ROOT / name, interpolate=False)
        assert not {key for key in CREDENTIALS if template.get(key)}
    for path in ROOT.glob("docker-compose*.yml"):
        content = path.read_text(encoding="utf-8")
        for key in CREDENTIALS:
            assert not re.search(r"\$\{" + key + r":-[^}]+\}", content), key


@pytest.mark.parametrize("role", ["api", "worker", "analysis-worker"])
def test_omitted_credentials_have_no_development_fallback(monkeypatch, role):
    for key in CREDENTIALS:
        monkeypatch.delenv(key, raising=False)
    settings = Settings(app_env="development", service_role=role, _env_file=None)
    for key in CREDENTIALS - {"POSTGRES_PASSWORD", "AI_PROVIDER_ENCRYPTION_KEY"}:
        assert not bool(getattr(settings, key.lower())), key
    with pytest.raises(ValueError, match="missing"):
        settings.require_runtime_credentials()
