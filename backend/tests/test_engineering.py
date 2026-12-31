"""Configuration, schema readiness and the public HTTP contract."""

from pathlib import Path

import pytest
from pydantic import ValidationError

from app.config import DatabaseSettings, HostSettings, Limits, StorageSettings
from app.db.session import check_database
from app.main import app


def test_database_is_compatible():
    check_database()


def test_settings_are_independent_of_working_directory(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    Path(".env").write_text("MAX_BYTES=-1\n")
    assert Limits.model_config["env_file"] == (
        Path(__file__).resolve().parents[2] / ".env"
    )
    monkeypatch.setenv("MAX_BYTES", "123")
    assert Limits().max_bytes == 123


@pytest.mark.parametrize(
    ("model", "key", "value"),
    [
        (DatabaseSettings, "POSTGRES_PASSWORD", ""),
        (DatabaseSettings, "POSTGRES_PORT", "65536"),
        (StorageSettings, "MINIO_ROOT_PASSWORD", "short"),
        (Limits, "TIMEOUT_SECONDS", "0"),
        (Limits, "MAX_BYTES", "-1"),
        (HostSettings, "MEDIA_IMAGE_TARGET", "unknown"),
        (Limits, "MAX_RETRIES", "-1"),
    ],
)
def test_invalid_settings_are_redacted(monkeypatch, model, key, value):
    monkeypatch.setenv(key, value)
    with pytest.raises(ValidationError) as error:
        model()
    message = str(error.value)
    assert key.lower() in message
    assert "input_value" not in message


def test_openapi_exposes_only_the_public_contract():
    schema = app.openapi()
    paths = schema["paths"]
    base = "/api/downloads"
    status = base + "/{job_id}"
    assert set(paths) == {base, status, status + "/file"}
    assert set(paths[base]["post"]["responses"]) == {"202", "422"}
    assert set(paths[status]["get"]["responses"]) == {"200", "404", "422"}
    file_responses = paths[status + "/file"]["get"]["responses"]
    assert set(file_responses) == {"200", "404", "409", "422", "503"}
    assert set(file_responses["200"]["content"]) == {"video/mp4"}
    models = schema["components"]["schemas"]
    assert set(models["FileSummary"]["properties"]) == {
        "duration",
        "width",
        "height",
        "size",
        "sha256",
    }
    assert set(models["Download"]["required"]) == {
        "id",
        "status",
        "retries",
        "error",
        "failures",
        "delivery",
        "fps",
        "result",
    }


def test_shell_conflict_reports_only_the_key(tmp_path, monkeypatch):
    from app import config

    root_env = tmp_path / ".env"
    root_env.write_text("POSTGRES_PASSWORD=from-file\n")
    monkeypatch.setattr(config, "ENV_FILE", root_env)
    monkeypatch.setenv("POSTGRES_PASSWORD", "from-shell")
    with pytest.raises(SystemExit) as error:
        config.check_environment()
    assert (
        str(error.value)
        == "Conflicting environment variables: POSTGRES_PASSWORD"
    )
