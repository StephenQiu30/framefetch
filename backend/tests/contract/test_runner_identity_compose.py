"""Ordinary Compose rebuilds recover the installed identity without shell exports."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from tests.compose import assert_workspace_isolated

ROOT = Path(__file__).resolve().parents[3]
TOKEN = "synthetic-runner-token-with-at-least-32-bytes"


@pytest.mark.parametrize("installed", [False, True])
def test_normal_compose_start_scopes_installed_identity_to_runner(
    tmp_path, installed, compose_env
):
    if shutil.which("docker") is None:
        pytest.skip("Docker Compose CLI is needed to resolve optional env_file")
    compose = tmp_path / "docker-compose.yml"
    shutil.copyfile(ROOT / "docker-compose.yml", compose)
    from secrets import token_urlsafe

    for key in (
        "POSTGRES_PASSWORD",
        "MINIO_ACCESS_KEY",
        "MINIO_SECRET_KEY",
        "METRICS_ACCESS_KEY",
        "AUTH_JWT_SECRET",
        "AUTH_BOOTSTRAP_ADMIN_SECRET",
        "REQUEST_FINGERPRINT_SECRET",
        "RUNNER_HMAC_SECRET",
        "URL_ENCRYPTION_KEY",
    ):
        compose_env[key] = token_urlsafe(32)
    if installed:
        environment = tmp_path / ".local-runtime/identity/runner.env"
        environment.parent.mkdir(parents=True, mode=0o700)
        environment.write_text(f"COOKIE_SOURCE_TOKEN={TOKEN}\n")
        environment.chmod(0o600)
    for shell_token in (None, "stale-shell-token-must-not-override-installation"):
        shell = compose_env.copy()
        if shell_token:
            shell["COOKIE_SOURCE_TOKEN"] = shell_token
        shell["COOKIE_SOURCE_PAIRING_KEY"] = "host-only-pairing-key"
        result = subprocess.run(
            ["docker", "compose", "-f", str(compose), "config", "--format", "json"],
            cwd=tmp_path,
            env=shell,
            capture_output=True,
            text=True,
            check=True,
        )
        services = json.loads(result.stdout)["services"]
        assert_workspace_isolated(services)
        for name, service in services.items():
            values = service.get("environment", {})
            assert "COOKIE_SOURCE_PAIRING_KEY" not in values
            if name == "session-runner" and installed:
                assert values.get("COOKIE_SOURCE_TOKEN") == TOKEN
            else:
                assert "COOKIE_SOURCE_TOKEN" not in values
