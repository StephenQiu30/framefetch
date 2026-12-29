"""Keep Compose interpolation independent from the developer's environment."""

import os
from pathlib import Path

import pytest


@pytest.fixture
def compose_env(tmp_path: Path) -> dict[str, str]:
    env = {"PATH": os.environ["PATH"], "HOME": os.environ.get("HOME", str(tmp_path))}
    # Docker Desktop locates the Compose CLI plugin under Program Files.
    if os.name == "nt":
        env["ProgramFiles"] = os.environ["ProgramFiles"]
    return env
