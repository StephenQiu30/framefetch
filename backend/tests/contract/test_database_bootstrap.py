from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import urlsplit

import yaml
from app.core.config import Settings
from app.integrations.readiness import EXPECTED_DATABASE_TABLES
from tests.compose import load_compose

ROOT = Path(__file__).resolve().parents[2]
ENV_COMPOSE_PATH = ROOT.parent / "docker-compose-env.yml"
COMPOSE_PATH = ROOT.parent / "docker-compose.yml"
ENV_EXAMPLE_PATH = ROOT.parent / ".env.example"
SCHEMA_PATH = ROOT / "sql/schema.sql"
ROOT_README_PATH = ROOT.parent / "README.md"
FRONTEND_README_PATH = ROOT.parent / "frontend/README.md"
STARTUP_SCRIPT_PATH = ROOT.parent / "scripts/restart-project.ps1"
DOCKERFILE_PATH = ROOT / "Dockerfile"


def _service_block(document: str, service: str) -> str:
    match = re.search(
        rf"(?ms)^  {re.escape(service)}:\n(.*?)(?=^  [a-z][a-z0-9-]*:\n|\Z)",
        document,
    )
    assert match is not None
    return match.group(1)


def _env_value(path: Path, name: str) -> str:
    match = re.search(
        rf"(?m)^{re.escape(name)}=(.+)$", path.read_text(encoding="utf-8")
    )
    assert match is not None
    return match.group(1)


def test_execution_context_schema_supports_new_and_existing_databases() -> None:
    schema = SCHEMA_PATH.read_text(encoding="utf-8")
    create_jobs = schema.split("CREATE TABLE IF NOT EXISTS download_jobs (", 1)[
        1
    ].split(");", 1)[0]
    assert "execution_context JSONB" in create_jobs
    assert "execution_context_attempt INTEGER" in create_jobs
    assert (
        "ALTER TABLE download_jobs\n"
        "    ADD COLUMN IF NOT EXISTS execution_context JSONB;"
    ) in schema
    assert (
        "ALTER TABLE download_jobs\n"
        "    ADD COLUMN IF NOT EXISTS execution_context_attempt INTEGER;"
    ) in schema


def _assert_exact_http_origins(value: str) -> None:
    assert value
    assert "*" not in value
    assert "?" not in value
    for origin in value.split(","):
        parsed = urlsplit(origin)
        assert parsed.scheme in {"http", "https"}
        assert parsed.hostname is not None
        assert parsed.username is None
        assert parsed.password is None
        assert parsed.path == ""
        assert parsed.query == ""
        assert parsed.fragment == ""
        assert origin == f"{parsed.scheme}://{parsed.netloc}"
        _ = parsed.port


def test_environment_templates_do_not_override_duplicate_assignments() -> None:
    assignments = re.findall(
        r"(?m)^([A-Z][A-Z0-9_]*)=", ENV_EXAMPLE_PATH.read_text(encoding="utf-8")
    )
    assert len(assignments) == len(set(assignments))
    assert _env_value(ENV_EXAMPLE_PATH, "FRONTEND_BUILD_TARGET") == "development"


def test_storage_defaults_use_the_project_bucket() -> None:
    project = load_compose(COMPOSE_PATH)
    bucket = project["name"]
    assert Settings.model_fields["minio_bucket"].default == bucket
    for name in (".env.example", ".env.prod.example"):
        assert _env_value(ROOT.parent / name, "MINIO_BUCKET") == bucket
    initializer = load_compose(ENV_COMPOSE_PATH)["services"]["minio-init"]
    for service in (
        initializer,
        *(project["services"][name] for name in ("api", "worker", "analysis-worker")),
    ):
        assert (
            service["environment"]["MINIO_BUCKET"] == "${MINIO_BUCKET:-" + bucket + "}"
        )


def test_core_api_boot_does_not_wait_for_session_readiness() -> None:
    environment = ENV_EXAMPLE_PATH.read_text(encoding="utf-8")
    for removed in (
        "RUNNER_OPERATOR_BASE_URLS",
        "RUNNER_DEFAULT_ACCESS_POLICIES",
        "PROVIDER_SOURCE_ENCRYPTION_KEY",
        "AUTO_BROWSER_SOURCE_PROVIDERS",
        "COMPOSE_PROFILES",
    ):
        assert removed not in environment

    services = load_compose(COMPOSE_PATH)["services"]
    # `docker compose up` starts everything; there are no opt-in profiles.
    assert not any(config.get("profiles") for config in services.values())
    for service in ("api", "frontend", "worker"):
        assert not set(services[service].get("depends_on", {})) & set(
            ("session-runner",)
        )


def test_download_stack_does_not_build_or_wait_for_analysis_or_workspace() -> None:
    services = load_compose(COMPOSE_PATH)["services"]
    targets = ["frontend", "worker", "session-runner"]
    assert "up -d --build --wait " + " ".join(targets) in ROOT_README_PATH.read_text(
        encoding="utf-8"
    )
    selected: set[str] = set()
    while targets:
        service = targets.pop()
        if service not in selected:
            selected.add(service)
            targets.extend(services[service].get("depends_on", {}))
    assert selected == {
        "migrate",
        "api",
        "frontend",
        "worker",
        "session-runner",
        "egress-proxy",
        "youtube-pot-provider",
    }
    assert all(
        services[name].get("build", {}).get("context") != "./agent" for name in selected
    )


def test_frontend_compose_receives_only_required_runtime_configuration() -> None:
    expected = {
        "AUTH_WEB_COOKIE_NAME",
        "BACKEND_ORIGIN",
        "MINIO_ENDPOINT",
        "MINIO_INTERNAL_SECURE",
        "MINIO_PUBLIC_ENDPOINT",
        "MINIO_PUBLIC_SECURE",
        "SITE_URL",
        "SITE_INDEXABLE",
    }
    document = load_compose(COMPOSE_PATH)
    frontend = document["services"]["frontend"]
    api = document["services"]["api"]

    assert "env_file" not in frontend
    local_only = {"MINIO_LOCAL_BROWSER_ENDPOINT", "MINIO_LOCAL_BROWSER_SECURE"}
    assert set(frontend["environment"]) == expected | local_only
    assert (
        frontend["networks"]["app_net"]["ipv4_address"]
        == "${FRONTEND_IPV4_ADDRESS:-10.251.0.10}"
    )
    assert "${TRUSTED_PROXY_CIDRS" in api["environment"]["TRUSTED_PROXY_CIDRS"]
    assert api["environment"]["TRUSTED_WEB_PROXY_IPS"] == (
        f'["{frontend["networks"]["app_net"]["ipv4_address"]}"]'
    )


def test_production_analysis_is_opt_in() -> None:
    compose = load_compose(COMPOSE_PATH)
    environment = compose["services"]["api"]["environment"]
    for name in ("ANALYSIS_ENABLED", "SCREENPLAY_ANALYSIS_ENABLED"):
        assert environment[name] == "${" + name + ":-false}"


def test_current_schema_can_be_applied_repeatedly() -> None:
    schema = SCHEMA_PATH.read_text(encoding="utf-8")
    table_names = set(
        re.findall(r"^CREATE TABLE IF NOT EXISTS ([a-z_]+)", schema, re.MULTILINE)
    )

    assert table_names == EXPECTED_DATABASE_TABLES
    assert not re.search(r"^CREATE TABLE (?!IF NOT EXISTS)", schema, re.MULTILINE)
    assert not re.search(r"^CREATE INDEX (?!IF NOT EXISTS)", schema, re.MULTILINE)
    assert "analysis_report_unavailable" in schema
    assert "ck_analysis_jobs_succeeded_report" in schema
    assert "ix_download_jobs_queued_recovery" in schema
    assert "ck_download_jobs_source_shape" in schema
    assert "ck_media_imports_terminal_shape" in schema
    assert "ck_media_import_attempts_verifying_shape" in schema
    assert "ck_media_import_attempts_terminal_shape" in schema
    assert "ck_documents_ready_shape" in schema
    assert "ck_document_import_attempts_terminal_shape" in schema
    assert "ck_document_artifacts_deleted_shape" in schema
    assert "fk_analysis_jobs_document" in schema
    assert "ck_analysis_jobs_input_shape" in schema
    assert "SET source_kind = 'remote_provider'" in schema
    assert "result_contract = COALESCE(" in schema
    assert "ck_analysis_report_versions_result_kind" in schema
    assert "result_json ? 'kind'" in schema
    assert schema.count("'video_article'") >= 2
    assert "to_jsonb('video_visual_analysis'::text)" in schema
    assert "CREATE EXTENSION" not in schema
    assert "skill_instructions_sha256" in schema
    assert "sha256(convert_to(skill_instructions, 'UTF8'))" in schema
    assert "ck_analysis_jobs_skill_instructions_sha256" in schema
    assert "ALTER TABLE artifacts DROP COLUMN IF EXISTS expires_at" in schema
    assert "ALTER TABLE documents DROP COLUMN IF EXISTS expires_at" in schema
    assert "ALTER TABLE document_artifacts DROP COLUMN IF EXISTS expires_at" in schema
    assert (
        "ALTER TABLE analysis_report_artifacts DROP COLUMN IF EXISTS expires_at"
        in schema
    )
    assert (
        "ALTER TABLE analysis_jobs DROP COLUMN IF EXISTS retry_available_until"
        in schema
    )
    assert "('hongguo_web', '红果短剧官方分享', 230, TRUE, FALSE)" in schema
    assert "engine IN ('volcengine', 'deepseek', 'openai')" in schema
    assert "ck_ai_provider_canonical_key" in schema
    assert "key IN ('volcengine', 'deepseek', 'openai') AND key = engine" in schema
    assert "auth_mode = 'api_key'" in schema
    assert "ck_ai_provider_official_endpoint" in schema
    assert "DROP COLUMN IF EXISTS is_fallback" in schema
    assert "DROP INDEX IF EXISTS uq_ai_provider_fallback" in schema
    assert "DROP CONSTRAINT IF EXISTS ck_ai_provider_role_exclusive" in schema
    assert "'local-codex'" not in schema
    assert "DROP CONSTRAINT IF EXISTS ck_ai_provider_local_codex_shape" in schema
    assert "DROP CONSTRAINT IF EXISTS ck_ai_provider_openrouter_endpoint" in schema
    assert "ADD CONSTRAINT ck_ai_provider_local_codex_shape" not in schema
    assert "openrouter.ai" not in schema
    for table in (
        "provider_canary_results",
        "provider_route_cooldowns",
        "resolution_attempts",
    ):
        assert f"DROP TABLE IF EXISTS {table};" in schema
        assert f"CREATE TABLE IF NOT EXISTS {table}" not in schema
    for column in (
        "resolution_plan",
        "next_strategy_id",
        "remaining_budget_ms",
        "fence",
        "access_policy",
    ):
        assert f"ALTER TABLE download_intents DROP COLUMN IF EXISTS {column};" in schema
    assert "ADD COLUMN IF NOT EXISTS execution_context JSONB" in schema
    assert "'video.import.dead'" in schema


def test_compose_does_not_own_business_queues_or_retry_policy() -> None:
    for path in (COMPOSE_PATH, ENV_COMPOSE_PATH, ENV_EXAMPLE_PATH):
        document = path.read_text(encoding="utf-8")
        for token in (
            "declare_queue",
            "declare_exchange",
            "video.events",
            "video.download",
            "video.analysis-report",
            "video.import",
            "MAX_DOWNLOAD_ATTEMPTS",
            "ANALYSIS_MAX_RUNS_PER_JOB",
            "ANALYSIS_MANUAL_RETRIES_PER_DAY",
            "ANALYSIS_MANUAL_RETRY_MIN_INTERVAL_SECONDS",
        ):
            assert token not in document


def test_ai_provider_selection_is_not_configured_by_environment() -> None:
    for path in (
        ENV_EXAMPLE_PATH,
        COMPOSE_PATH,
    ):
        document = path.read_text(encoding="utf-8")
        for name in (
            "ANALYSIS_CLI_PROVIDER",
            "ANALYSIS_CODEX_MODEL",
            "ANALYSIS_CLAUDE_MODEL",
        ):
            assert name not in document


def test_compose_does_not_bundle_host_managed_infrastructure() -> None:
    compose = yaml.safe_dump(load_compose(COMPOSE_PATH), sort_keys=False)
    for service in (
        "postgres",
        "database-init",
        "kafka",
        "redis",
        "minio",
        "minio-init",
    ):
        assert not re.search(rf"(?m)^  {re.escape(service)}:$", compose)
    assert "profiles: [environment]" not in compose
    assert "/docker-entrypoint-initdb.d/" not in compose


def test_environment_bootstrap_provisions_analysis_storage_probe() -> None:
    compose = ENV_COMPOSE_PATH.read_text(encoding="utf-8")
    minio_init = _service_block(compose, "minio-init")

    assert "image: framefetch-minio:local" in minio_init
    assert "mc mb --ignore-existing" in minio_init
    assert "system/analysis-readiness" in minio_init
    assert "mc pipe" in minio_init


def test_environment_minio_applies_exact_browser_cors_origins() -> None:
    compose = ENV_COMPOSE_PATH.read_text(encoding="utf-8")
    minio = _service_block(compose, "minio")

    assert "image: framefetch-minio:local" in minio
    expected_setting = (
        'MINIO_API_CORS_ALLOW_ORIGIN: "${MINIO_CORS_ALLOWED_ORIGINS-'
        'http://127.0.0.1:8101,http://localhost:8101}"'
    )
    assert expected_setting in minio
    assert "entrypoint:" not in minio
    assert 'command: ["minio", "server", "/data"' in minio
    assert "/bin/sh" not in minio
    assert "/usr/bin/docker-entrypoint.sh" not in minio

    _assert_exact_http_origins(
        _env_value(ENV_EXAMPLE_PATH, "MINIO_CORS_ALLOWED_ORIGINS")
    )


def test_environment_storage_image_keeps_official_source_and_dependency_pins() -> None:
    services = load_compose(ENV_COMPOSE_PATH)["services"]
    storage = services["minio"]
    assert storage["image"] == services["minio-init"]["image"]
    dockerfile = (ROOT.parent / storage["build"]["context"] / "Dockerfile").read_text(
        encoding="utf-8"
    )
    bases = re.findall(r"(?m)^FROM (\S+)", dockerfile)
    assert bases
    assert all(re.search(r"@sha256:[0-9a-f]{64}$", image) for image in bases)
    assert "https://github.com/minio/minio.git" in dockerfile
    assert "git fetch --depth=1 origin 9e49d5e7a648f00e26f2246f4dc28e6b07f8c84a" in (
        dockerfile
    )
    assert dockerfile.count("go build -mod=readonly") == 2
    assert "-o /out/mc github.com/minio/mc" in dockerfile
    assert "-o /out/minio ." in dockerfile


def test_database_consumers_use_the_configured_postgres_service() -> None:
    compose = yaml.safe_dump(load_compose(COMPOSE_PATH), sort_keys=False)
    expected_endpoint = (
        "@${POSTGRES_HOST:-host.docker.internal}:${POSTGRES_PORT:-5432}/"
    )

    for service in ("api", "worker", "analysis-worker"):
        service_config = _service_block(compose, service)
        assert expected_endpoint in service_config
        assert "host.docker.internal:host-gateway" in service_config


def test_compose_uses_explicit_configuration_and_host_database() -> None:
    production = yaml.safe_dump(load_compose(COMPOSE_PATH), sort_keys=False)
    api = _service_block(production, "api")

    assert "env_file" not in api
    assert "@${POSTGRES_HOST:-host.docker.internal}:${POSTGRES_PORT:-5432}/" in api
    assert not re.search(r"(?m)^  database-init:$", production)


def test_compose_uses_typed_application_retention_defaults() -> None:
    compose = yaml.safe_dump(load_compose(COMPOSE_PATH), sort_keys=False)

    for variable in (
        "ARTIFACT_TTL_SECONDS",
        "ARTIFACT_GC_INTERVAL_SECONDS",
        "ARTIFACT_GC_BATCH_SIZE",
        "ANALYSIS_REPORT_TTL_SECONDS",
    ):
        assert variable not in compose


def test_api_receives_feature_flags_and_uses_typed_import_defaults() -> None:
    api = load_compose(COMPOSE_PATH)["services"]["api"]

    assert "env_file" not in api
    for variable in (
        "MEDIA_IMPORT_ENABLED",
        "DOCUMENT_IMPORT_ENABLED",
        "SCREENPLAY_ANALYSIS_ENABLED",
        "MEDIA_IMPORT_MAX_BYTES",
        "DOCUMENT_IMPORT_MAX_BYTES",
    ):
        assert variable in api["environment"]
    for name, expected in {
        "import_upload_session_ttl_seconds": 900,
        "import_upload_part_size_bytes": 33554432,
        "import_upload_max_parts": 1000,
        "import_upload_max_concurrency": 4,
        "import_rights_statement_version": "content-rights",
    }.items():
        assert name.upper() not in api["environment"]
        assert Settings.model_fields[name].get_default() == expected


def test_background_loops_share_one_private_worker_container() -> None:
    services = load_compose(COMPOSE_PATH)["services"]
    # Outbox, download, import and report run in one process.
    for retired in (
        "outbox",
        "worker-download",
        "worker-import",
        "worker-report",
        "provider-canary",
        "workspace-init",
        "provider-lease-redis",
    ):
        assert retired not in services
    worker = services["worker"]
    assert worker["environment"]["SERVICE_ROLE"] == "worker"
    assert "KAFKA_BOOTSTRAP_SERVERS" in worker["environment"]
    assert "KAFKA_BOOTSTRAP_SERVERS" in services["api"]["environment"]
    assert "env_file" not in worker
    assert "runner_egress_net" in worker["networks"]
    assert "ports" not in worker
    assert services["worker"]["networks"] == ["app_net", "runner_egress_net"]
    assert worker["command"] == ["python", "-m", "app.workers.main"]


def test_compose_assigns_each_application_container_its_process_entrypoint() -> None:
    commands = {
        "api": "app.main",
        "worker": "app.workers.main",
    }
    worker = load_compose(COMPOSE_PATH)["services"]["analysis-worker"]
    assert worker["command"] == ["node", "/app/agent/dist/main.js"]
    assert worker["build"]["additional_contexts"] == {
        "domain": "service:worker",
        "native": "service:model-gateway",
    }
    assert worker["image"] != "framefetch-worker:local"

    for service, module in commands.items():
        service_config = load_compose(COMPOSE_PATH)["services"][service]
        assert service_config["command"] == ["python", "-m", module]


def test_compose_isolates_media_dependencies_and_preserves_api_readiness() -> None:
    compose = load_compose(COMPOSE_PATH)
    services = compose["services"]

    for service in ("api", "worker", "analysis-worker"):
        dependencies = services[service].get("depends_on", {})
        assert not (
            {"media-runner", "egress-proxy", *("session-runner",)} & set(dependencies)
        )
    assert "127.0.0.1:8111/health/ready" in " ".join(
        services["api"]["healthcheck"]["test"]
    )
    assert services["frontend"]["depends_on"]["api"]["condition"] == ("service_healthy")
    assert "127.0.0.1:8101/" in " ".join(services["frontend"]["healthcheck"]["test"])
    assert "127.0.0.1:19100/health/runtime" in " ".join(
        services["session-runner"]["healthcheck"]["test"]
    )

    for service in ("worker", "analysis-worker", "session-runner"):
        assert services[service]["stop_grace_period"] == "90s"

    analysis_worker = services["analysis-worker"]
    assert analysis_worker["environment"]["SERVICE_ROLE"] == "analysis-worker"
    assert analysis_worker["networks"] == ["app_net"]
    assert "ports" not in analysis_worker
    for forbidden in ("RUNNER_HMAC_SECRET", "COOKIE_SOURCE_TOKEN"):
        assert forbidden not in analysis_worker["environment"]
    assert any(
        entry.startswith("/tmp/framefetch-analysis:")
        for entry in analysis_worker.get("tmpfs", [])
    )
    prod_analysis = _service_block(
        (ROOT.parent / "docker-compose-prod.yml").read_text(encoding="utf-8"),
        "analysis-worker",
    )
    assert "DATABASE_URL:" in prod_analysis
    for field in ("DATABASE_URL", "MINIO_ENDPOINT", "MINIO_BUCKET"):
        assert (
            analysis_worker["environment"][field]
            == services["worker"]["environment"][field]
        )
        assert f"ANALYSIS_{field}" not in analysis_worker["environment"]
        assert f"ANALYSIS_{field}" not in prod_analysis
    assert "URL_ENCRYPTION_KEY" not in prod_analysis


def test_gateway_is_the_only_writer_and_has_no_persistent_secrets() -> None:
    services = load_compose(COMPOSE_PATH)["services"]
    mounts = {
        name: entry
        for name, service in services.items()
        for entry in service.get("volumes", [])
        if isinstance(entry, str) and entry.startswith("model_gateway:")
    }
    assert mounts == {
        "api": "model_gateway:/run/framefetch:ro",
        "analysis-worker": "model_gateway:/run/framefetch:ro",
        "model-gateway": "model_gateway:/run/framefetch",
    }
    gateway = services["model-gateway"]
    assert not {"ports", "env_file", "environment", "secrets"} & set(gateway)
    assert gateway["read_only"] and gateway["cap_drop"] == ["ALL"]
    assert gateway["volumes"] == [mounts["model-gateway"]]
    for name, service in services.items():
        env = service.get("environment", {})
        assert ("AI_PROVIDER_ENCRYPTION_KEY" in env) == (
            name in {"api", "analysis-worker"}
        )
        assert ("URL_ENCRYPTION_KEY" in env) == (name in {"api", "worker"})
    assert "model-gateway" not in services["api"]["depends_on"]
    prod = (ROOT.parent / "docker-compose-prod.yml").read_text(encoding="utf-8")
    assert "AI_PROVIDER_ENCRYPTION_KEY" not in _service_block(prod, "worker")
    assert "URL_ENCRYPTION_KEY" not in _service_block(prod, "analysis-worker")


def test_project_documents_container_and_complete_local_entrypoints() -> None:
    root_readme = ROOT_README_PATH.read_text(encoding="utf-8")
    frontend_readme = FRONTEND_README_PATH.read_text(encoding="utf-8")
    startup_entrypoint = "docker compose up -d --build --wait"

    assert not STARTUP_SCRIPT_PATH.exists()
    assert not (ROOT.parent / "scripts/run-local-backend.py").exists()
    assert not (ROOT.parent / "scripts/start-local.sh").exists()
    assert not (ROOT.parent / "scripts/analysis-worker.sh").exists()
    assert not (ROOT / "app/workers/analysis/launchd.py").exists()
    assert startup_entrypoint in root_readme
    # Compose starts the business containers; host agents have explicit
    # installation commands and share the selected deployment environment.
    assert not (ROOT.parent / "start").exists()
    assert "app.workers.session.source_cli" not in root_readme
    assert not (ROOT / "app/workers/runner/provider_startup.py").exists()
    assert "provider_startup" not in root_readme
    assert "run-local-backend.py" not in root_readme
    assert "run-local-backend.py" not in frontend_readme
    assert "restart-project.ps1" not in root_readme
    assert not (ROOT / "app/workers/analysis/agent_cli.py").exists()
    assert not (ROOT / "app/workers/analysis/agent_lock.py").exists()
    assert not (ROOT / "app/workers/analysis/agent_platforms.py").exists()
    assert not (ROOT / "app/integrations/ai_cli").exists()
    assert "app.workers.analysis.agent_cli" not in root_readme
    assert "analysis-worker" in root_readme


def test_runtime_dependency_install_is_cached_and_retried() -> None:
    dockerfile = DOCKERFILE_PATH.read_text(encoding="utf-8")

    assert "target=/var/cache/apt,sharing=locked" in dockerfile
    assert "target=/var/lib/apt/lists,sharing=locked" in dockerfile
    assert "apt-get -o Acquire::Retries=5 update" in dockerfile
    assert "apt-get -o Acquire::Retries=5 install" in dockerfile


def test_compose_pins_shared_runner_workspace_to_the_mounted_container_path() -> None:
    compose = load_compose(COMPOSE_PATH)

    for service in ("worker", "session-runner"):
        service_config = compose["services"][service]
        assert service_config["environment"]["RUNNER_WORKSPACE_ROOT"] == "/work"
        assert "runner_work:/work" in service_config["volumes"]
    # The image owns /work, so a fresh volume starts private without an init job.
    assert "install -d -o 10001 -g 10001 -m 0700 /work" in DOCKERFILE_PATH.read_text(
        encoding="utf-8"
    )


def test_anonymous_runner_retains_private_network_and_workspace() -> None:
    compose = load_compose(COMPOSE_PATH)
    services = compose["services"]
    runner = services["session-runner"]
    assert "session-broker" not in services
    assert "runner_rpc_net" not in compose["networks"]
    assert set(runner["networks"]) == {"runner_egress_net", "youtube_pot_net"}
    assert runner["volumes"] == [
        "runner_work:/work",
        "browser_profiles:/var/lib/framefetch-browser",
    ]
    assert (
        runner["environment"]["RUNNER_BROWSER_PROFILE_ROOT"]
        == "/var/lib/framefetch-browser"
    )
    assert runner["shm_size"] == "256m"
    assert "ports" not in runner
    assert "DATABASE_URL" not in runner["environment"]
    assert not any(key.startswith("RUNNER_SESSION_") for key in runner["environment"])
    assert runner["read_only"] is True
    assert "proxy_uplink_net" not in runner["networks"]
    for service in ("api", "worker"):
        assert "runner_egress_net" in services[service]["networks"]


def test_infrastructure_broker_writes_to_the_mounted_data_volume() -> None:
    config = load_compose(ENV_COMPOSE_PATH)
    kafka = config["services"]["kafka"]
    log_dir = kafka["environment"]["KAFKA_LOG_DIRS"]
    assert log_dir.startswith("/")
    assert f"video_env_kafka_data:{log_dir}" in kafka["volumes"]
    assert "video_env_kafka_data" in config["volumes"]
    assert kafka["environment"].get("KAFKA_METADATA_LOG_DIR", log_dir) == log_dir


def test_default_partitions_cover_the_configured_worker_concurrency() -> None:
    from app.workers.check_kafka import required_partitions

    kafka = load_compose(ENV_COMPOSE_PATH)["services"]["kafka"]
    for template in (ENV_EXAMPLE_PATH, ROOT.parent / ".env.prod.example"):
        settings = Settings(
            _env_file=None,
            download_worker_threads=int(
                _env_value(template, "DOWNLOAD_WORKER_THREADS")
            ),
            import_report_workers=int(_env_value(template, "IMPORT_REPORT_WORKERS")),
        )
        assert kafka["environment"]["KAFKA_NUM_PARTITIONS"] >= max(
            required_partitions(settings).values()
        )


def test_compose_has_shared_business_production_and_infrastructure_files() -> None:
    assert {path.name for path in ROOT.parent.glob("*compose*.y*ml")} == {
        "docker-compose.yml",
        "docker-compose-env.yml",
        "docker-compose-prod.yml",
        "docker-compose-kafka.yml",
    }
    override = load_compose(ROOT.parent / "docker-compose-kafka.yml")
    assert override["networks"]["existing_kafka"]["external"] is True
    assert set(override["services"]) == {"api", "worker", "analysis-worker"}
    for client in override["services"].values():
        assert client["networks"] == ["existing_kafka"]
        assert "KAFKA_BOOTSTRAP_SERVERS" in client["environment"]
    compose = load_compose(COMPOSE_PATH)
    assert not any("extends" in service for service in compose["services"].values())
    assert "database-init" not in load_compose(ENV_COMPOSE_PATH)["services"]
    assert compose["services"]["migrate"]["command"] == [
        "python",
        "-m",
        "app.workers.migrate",
    ]
    frontend = compose["services"]["frontend"]
    assert frontend["build"]["target"] == "${FRONTEND_BUILD_TARGET:-development}"
    # Dockerfile stages select their own NODE_ENV, workdir and command.
    assert not {"NODE_ENV"} & frontend["environment"].keys()
    assert "command" not in frontend
    assert "working_dir" not in frontend
    assert (
        "--env-file .env.prod -f docker-compose.yml -f docker-compose-prod.yml up"
        in ROOT_README_PATH.read_text(encoding="utf-8")
    )


def test_projects_build_and_run_separate_images() -> None:
    services = load_compose(COMPOSE_PATH)["services"]
    backend = services["api"]
    frontend = services["frontend"]
    assert backend["build"]["context"] == "./backend"
    assert frontend["build"]["context"] == "./frontend"
    assert backend["image"] != frontend["image"]
    assert frontend["healthcheck"]["test"][1] == "node"
    assert not (ROOT.parent / "Dockerfile").exists()
    assert "frontend-builder" not in (ROOT / "Dockerfile").read_text()
    assert "python:" not in (ROOT.parent / "frontend/Dockerfile").read_text()


def test_workspace_is_loopback_only_and_independent_of_business_services() -> None:
    services = load_compose(COMPOSE_PATH)["services"]
    workspace = services["workspace"]
    assert workspace["build"]["context"] == "./workspace"
    assert workspace["ports"] == ["127.0.0.1:8130:3000"]
    assert workspace["networks"] == ["workspace_net"]
    assert not {"environment", "env_file", "volumes", "depends_on"} & workspace.keys()
    assert "127.0.0.1:3000/docs" in " ".join(workspace["healthcheck"]["test"])
    for name, service in services.items():
        if name != "workspace":
            assert "workspace_net" not in service.get("networks", [])
            assert "workspace" not in service.get("depends_on", {})
    api = services["api"]
    assert "WORKSPACE_CONTENT_DIR" not in api["environment"]
    assert not any("workspace" in str(volume) for volume in api.get("volumes", []))
    assert not (ROOT.parent / "docs").exists()
    assert (ROOT.parent / "workspace/content/index.mdx").is_file()
    environment = ENV_EXAMPLE_PATH.read_text()
    assert "WORKSPACE_HOST_PORT" not in environment
    assert "WORKSPACE_IPV4_ADDRESS" not in environment


def test_application_images_share_dependencies_only_with_matching_roles() -> None:
    services = load_compose(COMPOSE_PATH)["services"]
    base = ("runtime", "framefetch:local")
    media = ("media-worker", "framefetch-worker:local")
    assert {
        name: (service["build"].get("target"), service["image"])
        for name, service in services.items()
        if service.get("build", {}).get("context") == "./backend"
    } == {
        "api": base,
        "migrate": base,
        "worker": media,
        "session-runner": ("session-runner", "framefetch-runner:local"),
    }
    dockerfile = DOCKERFILE_PATH.read_text()
    stages = {
        name: (parent, body)
        for parent, name, body in re.findall(
            r"(?ms)^FROM (\S+) AS (\S+)\s+(.*?)(?=^FROM |\Z)", dockerfile
        )
    }
    assert stages["runtime"][0] == "python-base"
    assert stages["media-tools"][0] == "python-base"
    assert stages["media-worker"][0] == stages["session-runner"][0] == "media-tools"
    for name in ("runtime", "media-worker", "session-runner"):
        assert "USER appuser" in stages[name][1]
    assert "ffmpeg" in stages["media-tools"][1]
    assert "/usr/local/bin/node" in stages["media-tools"][1]
    assert "playwright install" in stages["session-runner"][1]
    assert "--group runner" in stages["runner-builder"][1]
    # yt-dlp and the YouTube helper run outside the image WORKDIR with a
    # sanitized environment. Importability from the source directory is not enough.
    runner = stages["session-runner"][1]
    # Only the execution image needs extractor bytecode. Source changes must
    # reuse the engine layer and must not recompile the browser dependencies.
    assert "python -m compileall" in runner
    assert runner.index("python -m compileall") < runner.index("app ./app")
    assert "site-packages/yt_dlp" in runner
    assert dockerfile.count("python -m compileall") == 1
    assert (
        "python -I -c" in runner and "import app.workers.runner.youtube_proof" in runner
    )
    assert "PYTHONPATH" not in runner
    for name in ("python-base", "runtime", "media-tools", "media-worker"):
        assert not re.search(
            r"chromium|playwright|xauth|runner-builder", stages[name][1]
        )
    for name in ("python-base", "runtime"):
        assert not re.search(r"ffmpeg|node-runtime", stages[name][1])


def test_runtime_base_images_are_pinned_without_host_architecture_override() -> None:
    for path in (
        DOCKERFILE_PATH,
        ROOT.parent / "frontend/Dockerfile",
        ROOT.parent / "workspace/Dockerfile",
    ):
        stages = re.findall(r"^FROM (\S+) AS (\S+)", path.read_text(), re.MULTILINE)
        assert stages
        earlier: set[str] = set()
        for reference, name in stages:
            # A stage may build on an earlier stage; external bases are pinned.
            assert reference in earlier or re.fullmatch(
                r"[^@]+@sha256:[0-9a-f]{64}", reference
            ), reference
            earlier.add(name)
        assert "FROM --platform=" not in path.read_text()


def test_anonymous_and_guest_execution_services_are_removed():
    services = load_compose(COMPOSE_PATH)["services"]
    assert (
        not {
            "media-runner",
            "provider-guest",
            "provider-guest-init",
            "douyin-guest-runner",
        }
        & services.keys()
    )


def test_collaboration_contract_uses_the_final_execution_design() -> None:
    agents = (ROOT.parent / "AGENTS.md").read_text()
    assert (
        "公开线路（content_scope=public）只处理能够正向证明为公开、免费、非 DRM 的 "
        "HTTP(S) 内容；"
        "带着 Cookie 也不扩张到 private、follow-only、会员/购买或地域受限内容。"
    ) in agents
    assert (
        "personal_full 只适用于腾讯视频、优酷：处理账号可访问的完整非 DRM 单视频，"
        "必须保留原始完整时长，并通过最终文件校验。"
    ) in agents
    assert (
        "identity 与 content_scope 是两个独立维度，读取账号材料不等于放宽内容范围。"
    ) in agents
    assert "解析引擎第 9 节的十二字段非敏感摘要" in agents
    assert "第 8 节的十三类" in agents
    assert "layer、stage、gate、结构化 evidence" in agents
    assert "六字段" not in agents
    assert "十类失败" not in agents
