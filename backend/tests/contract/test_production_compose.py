"""Production uses the runtime image and its explicitly selected environment."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from tests.compose import assert_workspace_isolated

ROOT = Path(__file__).resolve().parents[3]


@pytest.mark.parametrize("external_broker", [False, True])
def test_production_compose_isolates_configuration_and_disables_watch(
    tmp_path, compose_env, external_broker
):
    if shutil.which("docker") is None:
        pytest.skip("Docker Compose CLI is needed to resolve production overrides")
    files = ["docker-compose.yml", "docker-compose-prod.yml"]
    if external_broker:
        files.append("docker-compose-kafka.yml")
    for name in files:
        shutil.copyfile(ROOT / name, tmp_path / name)
    # A local development file must not supply any production values.
    (tmp_path / ".env").write_text("SITE_URL=http://development.invalid\n")
    template = (ROOT / ".env.prod.example").read_text(encoding="utf-8")
    production = "\n".join(
        f"{line}synthetic-production-value-with-at-least-32-bytes"
        if line.endswith("=")
        else line
        for line in template.splitlines()
        if not line.startswith(("#", "SMTP_", "EGRESS_"))
    )
    (tmp_path / ".env.prod").write_text(
        production.replace("replace-with-public-host", "production.invalid").replace(
            "replace-with-public-storage-host", "storage.production.invalid"
        )
    )
    command = [
        "docker",
        "compose",
        "--env-file",
        ".env.prod",
        *(arg for name in files for arg in ("-f", name)),
        "config",
        "--format",
        "json",
    ]
    compose_env["IMPORT_REPORT_WORKERS"] = "3"
    result = subprocess.run(
        command,
        cwd=tmp_path,
        env=compose_env,
        capture_output=True,
        text=True,
        check=True,
    )
    services = json.loads(result.stdout)["services"]
    assert_workspace_isolated(services)
    assert services["worker"]["environment"]["IMPORT_REPORT_WORKERS"] == "3"
    if external_broker:
        assert {
            name
            for name, service in services.items()
            if "existing_kafka" in service.get("networks", {})
        } == {"api", "worker", "analysis-worker"}
    assert services["egress-proxy"]["ulimits"]["nofile"] == {
        "soft": 65536,
        "hard": 65536,
    }
    assert services["frontend"]["build"]["target"] == "runtime"
    assert (
        services["frontend"]["environment"]["SITE_URL"] == "https://production.invalid"
    )
    for name in ("migrate", "api", "worker", "session-runner"):
        assert services[name]["environment"]["APP_ENV"] == "production"
    for name in ("api", "frontend", "worker", "session-runner"):
        assert not services[name].get("develop")
    for name in ("api", "frontend"):
        assert services[name]["environment"]["MINIO_LOCAL_BROWSER_ENDPOINT"] == ""
        assert services[name]["environment"]["MINIO_PUBLIC_SECURE"] == "true"
    assert "AUTH_JWT_SECRET" not in services["session-runner"]["environment"]
    assert "DATABASE_URL" not in services["session-runner"]["environment"]
    workspace = services["workspace"]
    assert workspace["ports"][0]["host_ip"] == "127.0.0.1"
    assert not workspace.get("environment")
    assert not workspace.get("depends_on")
    assert not workspace.get("volumes")

    (tmp_path / ".env.prod").write_text("SITE_URL=https://production.invalid\n")
    missing = subprocess.run(
        command,
        cwd=tmp_path,
        env=compose_env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert missing.returncode != 0
    assert "Configure" in missing.stderr
