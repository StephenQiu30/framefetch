"""Read standalone Compose definitions without a Docker daemon."""

from pathlib import Path
from typing import Any

import yaml


def load_compose(path: Path) -> dict[str, Any]:
    return yaml.safe_load(path.read_text(encoding="utf-8"))


def assert_workspace_isolated(services: dict[str, Any]) -> None:
    """Check the effective Compose model, including all selected overrides."""
    workspace = services["workspace"]
    assert set(workspace["networks"]) == {"workspace_net"}
    for name, service in services.items():
        if name != "workspace":
            assert "workspace_net" not in service.get("networks", {})
    for key in ("depends_on", "environment", "env_file", "volumes", "secrets"):
        assert not workspace.get(key), key
    (binding,) = workspace["ports"]
    assert binding["host_ip"] == "127.0.0.1"
    assert str(binding["published"]) == "8130"
    assert binding["target"] == 3000
    assert workspace["cap_drop"] == ["ALL"]
    assert "no-new-privileges:true" in workspace["security_opt"]
