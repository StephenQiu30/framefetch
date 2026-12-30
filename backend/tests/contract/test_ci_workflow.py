from pathlib import Path

import yaml

WORKFLOW_PATH = Path(__file__).resolve().parents[3] / ".github/workflows/ci.yml"


def test_ci_is_limited_to_deterministic_system_tests() -> None:
    workflow = yaml.safe_load(WORKFLOW_PATH.read_text(encoding="utf-8"))
    jobs = workflow["jobs"]

    assert set(jobs) == {"backend-tests", "agent-tests", "frontend-tests", "workspace"}
    assert {job["name"] for job in jobs.values()} == {
        "Backend tests",
        "Agent tests",
        "Frontend tests",
        "Workspace",
    }

    commands = "\n".join(
        step.get("run", "") for job in jobs.values() for step in job["steps"]
    )
    assert "pytest -q" in commands
    assert "pnpm test" in commands
    assert "pnpm build" in commands
    assert "docker compose" not in commands
    assert "npm audit" not in commands


def test_ci_actions_are_pinned_to_commits() -> None:
    workflow = yaml.safe_load(WORKFLOW_PATH.read_text(encoding="utf-8"))

    for job in workflow["jobs"].values():
        for step in job["steps"]:
            reference = step.get("uses")
            if reference is None:
                continue
            _, revision = reference.rsplit("@", maxsplit=1)
            assert len(revision) == 40
            assert all(character in "0123456789abcdef" for character in revision)


def test_ci_keeps_all_quality_gates_blocking() -> None:
    workflow = yaml.safe_load(WORKFLOW_PATH.read_text(encoding="utf-8"))
    _assert_quality_gates(workflow)


def test_backend_ci_runs_real_kafka_delivery_checks() -> None:
    backend = yaml.safe_load(WORKFLOW_PATH.read_text(encoding="utf-8"))["jobs"][
        "backend-tests"
    ]
    broker = backend["services"]["kafka"]
    address = backend["env"]["TEST_KAFKA_BOOTSTRAP_SERVERS"]
    assert address == "127.0.0.1:9092"
    assert "9092:9092" in broker["ports"]
    assert broker["env"]["KAFKA_ADVERTISED_LISTENERS"] == f"PLAINTEXT://{address}"
    assert broker["env"]["KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR"] == 1
    assert broker["env"]["KAFKA_AUTO_CREATE_TOPICS_ENABLE"] == "false"
    assert "--health-cmd" in broker["options"]
    commands = [step.get("run", "") for step in backend["steps"]]
    (prepare,) = [command for command in commands if "kafka-topics.sh" in command]
    assert 'docker exec "${{ job.services.kafka.id }}"' in prepare
    assert "--create" in prepare and "--topic framefetch.test.delivery" in prepare
    assert commands.index(prepare) < next(
        i for i, command in enumerate(commands) if "pytest -q" in command
    )


def _assert_quality_gates(workflow: dict) -> None:
    expected = {
        "backend-tests": (
            "sudo apt-get install --yes --no-install-recommends "
            "redis-server redis-tools ffmpeg",
            "command -v redis-server",
            "command -v redis-cli",
            "command -v ffmpeg",
            "command -v ffprobe",
            "uv sync --frozen --dev",
            "uv run --frozen ruff check app tests",
            "uv run --frozen ruff format --check app tests",
            "uv run --frozen mypy app",
            "uv run --frozen pytest -q -rs",
        ),
        "agent-tests": ("npm ci --ignore-scripts", "npm run build", "npm test"),
        "frontend-tests": (
            "pnpm install --frozen-lockfile",
            'OPENAPI_SCHEMA_URL="$RUNNER_TEMP/framefetch-openapi.json" '
            "pnpm openapi:check",
            "pnpm format:check",
            "pnpm lint",
            "pnpm test",
            "pnpm build",
        ),
        "workspace": (
            "node --test extension/*.test.cjs",
            "node backend/scripts/check_docs.mjs",
            "pnpm install --frozen-lockfile",
            "pnpm lint",
            "pnpm format:check",
            "pnpm types:check",
            "pnpm test",
            "pnpm build",
            "node --test tests/markdown-standalone.test.mjs",
        ),
    }
    # PyYAML uses YAML 1.1, where the unquoted `on` key is a boolean.
    triggers = workflow[True]
    assert triggers["push"]["branches"] == ["main"]
    assert triggers["pull_request"]["branches"] == ["main"]
    assert workflow["permissions"] == {"contents": "read"}
    for event in ("push", "pull_request"):
        assert not {"paths", "paths-ignore"} & triggers[event].keys()
    for name, required in expected.items():
        job = workflow["jobs"][name]
        assert "if" not in job and not job.get("continue-on-error")
        commands = []
        for step in job["steps"]:
            assert "if" not in step and not step.get("continue-on-error")
            if name == "agent-tests" and "run" in step:
                assert step.get("working-directory") == "agent"
            if name == "workspace" and "run" in step:
                at_root = step["run"].startswith(
                    ("node backend/", "node --test extension/")
                )
                assert step.get("working-directory") == (
                    None if at_root else "workspace"
                )
            commands.extend(step.get("run", "").splitlines())
        assert all(command in commands for command in required)
        assert not any(
            "|| true" in command or "set +e" in command for command in commands
        )


def test_quality_gate_contract_rejects_missing_or_nonblocking_checks() -> None:
    from copy import deepcopy

    import pytest

    workflow = yaml.safe_load(WORKFLOW_PATH.read_text(encoding="utf-8"))
    for mutation in (
        "missing-command",
        "skip-job",
        "skip-step",
        "ignore-failure",
        "path-filter",
    ):
        changed = deepcopy(workflow)
        job = changed["jobs"]["frontend-tests"]
        if mutation == "missing-command":
            step = next(
                step for step in job["steps"] if "pnpm lint" in step.get("run", "")
            )
            step["run"] = step["run"].replace("pnpm lint", "")
        elif mutation == "skip-job":
            job["if"] = "false"
        elif mutation == "skip-step":
            job["steps"][-1]["if"] = "steps.cache.outputs.cache-hit != 'true'"
        elif mutation == "path-filter":
            changed[True]["push"]["paths"] = ["frontend/**"]
        else:
            job["steps"][-1]["continue-on-error"] = True
        with pytest.raises(AssertionError):
            _assert_quality_gates(changed)


def test_ci_toolchain_matches_node_manifests() -> None:
    import json

    root = WORKFLOW_PATH.parents[2]
    workflow = yaml.safe_load(WORKFLOW_PATH.read_text())
    workspace = workflow["jobs"]["workspace"]["steps"]
    assert any(
        step.get("uses", "").startswith("actions/setup-python@")
        and step["with"]["python-version"] == "3.12"
        for step in workspace
    )
    agent = workflow["jobs"]["agent-tests"]["steps"]
    assert any(
        step.get("uses", "").startswith("actions/setup-node@")
        and step["with"]["cache-dependency-path"] == "agent/package-lock.json"
        for step in agent
    )
    for job, folder in (("frontend-tests", "frontend"), ("workspace", "workspace")):
        path = f"{folder}/package.json"
        manifest = json.loads((root / path).read_text(encoding="utf-8"))
        steps = workflow["jobs"][job]["steps"]
        pnpm = next(
            step
            for step in steps
            if step.get("uses", "").startswith("pnpm/action-setup@")
        )["with"]
        assert f"pnpm@{pnpm['version']}" == manifest["packageManager"]
        assert pnpm["package_json_file"] == path
        assert pnpm["cache_dependency_path"] == f"{folder}/pnpm-lock.yaml"
    package = json.loads((root / "frontend/package.json").read_text(encoding="utf-8"))
    assert (
        "git ls-files --others --exclude-standard -- src/api"
        in package["scripts"]["openapi:check"]
    )


def test_binary_frontend_assets_are_not_forced_to_text() -> None:
    import subprocess

    root = WORKFLOW_PATH.parents[2]
    assets = sorted((root / "frontend/public").glob("*.png"))
    assets += sorted((root / "frontend/public").glob("*.ico"))
    assert assets
    result = subprocess.run(
        ["git", "check-attr", "text", "--", *map(str, assets)],
        cwd=root,
        check=True,
        capture_output=True,
        text=True,
    )
    assert all(not line.endswith(": set") for line in result.stdout.splitlines())


def _assert_main_runs_are_preserved(workflow: dict) -> None:
    concurrency = workflow["concurrency"]
    assert concurrency["group"] == (
        "ci-${{ github.workflow }}-${{ github.event_name }}-"
        "${{ github.event.pull_request.number || github.sha }}"
    )
    assert (
        concurrency["cancel-in-progress"]
        == "${{ github.event_name == 'pull_request' }}"
    )


def test_ci_preserves_each_main_commit_and_only_supersedes_pr_runs() -> None:
    from copy import deepcopy

    import pytest

    workflow = yaml.safe_load(WORKFLOW_PATH.read_text(encoding="utf-8"))
    _assert_main_runs_are_preserved(workflow)
    for group, cancel in (
        ("ci-${{ github.ref }}", False),
        (workflow["concurrency"]["group"], True),
    ):
        changed = deepcopy(workflow)
        changed["concurrency"] = {"group": group, "cancel-in-progress": cancel}
        with pytest.raises(AssertionError):
            _assert_main_runs_are_preserved(changed)
