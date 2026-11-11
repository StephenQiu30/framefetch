from __future__ import annotations

import logging
from dataclasses import replace
from datetime import UTC, datetime
from uuid import UUID

import pytest
from app.api.deps import get_current_admin, get_current_user
from app.core.config import Settings
from app.main import create_app
from app.services.ai_provider_models import (
    OFFICIAL_ENGINE_ORDER,
    AiProviderAuthMode,
    AiProviderConnectionTestResult,
    AiProviderEngine,
    AiProviderError,
    AiProviderErrorCode,
    AiProviderProfile,
)
from app.services.ai_provider_presets import (
    default_preset_for_engine,
    model_supports_vision,
    preset_for_profile,
    presets_for_engine,
    resolve_preset,
    service_display_name,
    structured_output_mode_for_engine,
)
from app.services.ai_providers import AiProviderServiceView
from app.services.auth.models import CurrentUser, UserRole
from fastapi.testclient import TestClient

NOW = datetime(2026, 8, 13, tzinfo=UTC)
ADMIN = CurrentUser(
    UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"),
    "admin",
    "admin@example.com",
    UserRole.ADMIN,
    NOW,
    NOW,
)
USER = replace(ADMIN, role=UserRole.USER)


class Providers:
    def __init__(self) -> None:
        self.items: dict[str, AiProviderProfile] = {}
        self.received_secrets: dict[str, str] = {}
        self.last_test_payload: dict[str, object] | None = None

    def _to_view(self, engine: AiProviderEngine) -> AiProviderServiceView:
        saved = self.items.get(engine.value)
        presets = presets_for_engine(engine)
        default_preset = default_preset_for_engine(engine)
        if saved is None:
            return AiProviderServiceView(
                engine=engine,
                display_name=service_display_name(engine),
                credential_configured=False,
                is_active=False,
                preset_id=default_preset.id,
                base_url=default_preset.base_url,
                model=default_preset.default_model,
                supports_vision=model_supports_vision(
                    engine,
                    default_preset.default_model,
                    base_url=default_preset.base_url,
                ),
                supports_models_endpoint=default_preset.supports_models_endpoint,
                structured_output_mode=structured_output_mode_for_engine(engine),
                presets=presets,
                updated_at=None,
            )
        preset = preset_for_profile(engine, saved.base_url) or default_preset
        return AiProviderServiceView(
            engine=engine,
            display_name=service_display_name(engine),
            credential_configured=True,
            is_active=saved.is_active,
            preset_id=preset.id,
            base_url=saved.base_url or preset.base_url,
            model=saved.model,
            supports_vision=model_supports_vision(
                engine, saved.model, base_url=saved.base_url
            ),
            supports_models_endpoint=preset.supports_models_endpoint,
            structured_output_mode=structured_output_mode_for_engine(engine),
            presets=presets,
            updated_at=saved.updated_at,
        )

    async def list_services(self, actor: CurrentUser):
        assert actor == ADMIN
        return tuple(self._to_view(engine) for engine in OFFICIAL_ENGINE_ORDER)

    async def agent_available(self, actor: CurrentUser) -> bool:
        assert actor == ADMIN
        return True

    async def configure_service(
        self,
        actor: CurrentUser,
        engine: AiProviderEngine,
        *,
        preset_id: str | None = None,
        model: str | None = None,
        api_key: str | None = None,
        activate: bool = True,
    ):
        assert actor == ADMIN
        current = self.items.get(engine.value)
        current_preset = (
            preset_for_profile(engine, current.base_url)
            if current is not None
            else None
        )
        preset = (
            resolve_preset(engine, preset_id=preset_id)
            if preset_id is not None
            else (current_preset or default_preset_for_engine(engine))
        )
        endpoint_changed = current is not None and current.base_url != preset.base_url
        if api_key is not None and api_key.strip():
            self.received_secrets[engine.value] = api_key.strip()
        elif current is None or endpoint_changed:
            raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)

        if activate:
            self.items = {
                key: replace(item, is_active=False) if key != engine.value else item
                for key, item in self.items.items()
            }
        effective_model = (
            model.strip()
            if model is not None
            else (
                current.model
                if current is not None and current_preset == preset
                else preset.default_model
            )
        )
        self.items[engine.value] = AiProviderProfile(
            key=engine.value,
            display_name=service_display_name(engine),
            engine=engine,
            auth_mode=AiProviderAuthMode.API_KEY,
            base_url=preset.base_url,
            model=effective_model,
            credential_ciphertext=b"ciphertext",
            credential_key_id="fernet-test",
            is_active=activate or (current.is_active if current is not None else False),
            created_at=NOW,
            updated_at=NOW,
        )
        return self._to_view(engine)

    async def activate_service(self, actor: CurrentUser, engine: AiProviderEngine):
        assert actor == ADMIN
        if engine.value not in self.items:
            raise AiProviderError(AiProviderErrorCode.NOT_FOUND)
        self.items = {
            item_key: replace(item, is_active=item_key == engine.value)
            for item_key, item in self.items.items()
        }
        return self._to_view(engine)

    async def clear_service(self, actor: CurrentUser, engine: AiProviderEngine) -> None:
        assert actor == ADMIN
        if self.items.pop(engine.value, None) is None:
            raise AiProviderError(AiProviderErrorCode.NOT_FOUND)

    async def test_connection(
        self,
        actor: CurrentUser,
        *,
        engine: AiProviderEngine,
        preset_id: str | None = None,
        model: str | None = None,
        api_key: str | None = None,
    ) -> AiProviderConnectionTestResult:
        assert actor == ADMIN
        self.last_test_payload = {
            "engine": engine,
            "preset_id": preset_id,
            "model": model,
            "api_key": api_key,
        }
        current = self.items.get(engine.value)
        current_preset = (
            preset_for_profile(engine, current.base_url)
            if current is not None
            else None
        )
        preset = (
            resolve_preset(engine, preset_id=preset_id)
            if preset_id is not None
            else (current_preset or default_preset_for_engine(engine))
        )
        if not (api_key and api_key.strip()):
            if current is None or current.base_url != preset.base_url:
                raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)
        effective_model = model or (
            current.model
            if current is not None and current_preset == preset
            else preset.default_model
        )
        supports_vision = model_supports_vision(
            engine, effective_model, base_url=preset.base_url
        )
        return AiProviderConnectionTestResult(
            ok=True,
            status=(
                "ok"
                if preset.supports_models_endpoint
                else "models_unsupported_chat_ok"
            ),
            http_status=200,
            preset_id=preset.id,
            supports_vision=supports_vision,
            structured_output_mode=structured_output_mode_for_engine(engine),
            models_endpoint_supported=preset.supports_models_endpoint,
            chat_endpoint_reachable=True,
            discovered_models=(
                ("doubao-seed-2-0-lite",) if preset.supports_models_endpoint else ()
            ),
            latency_ms=42,
            vision_notice=(
                "支持多模态图像输入，可执行全量视频与文档 Skill。"
                if supports_vision
                else "当前模型为纯文本模型，仅支持剧本与文档类 Skill。"
            ),
            capability_notice=(
                "官方推理与模型列表端点均可达。"
                if preset.supports_models_endpoint
                else "当前端点不支持 GET /models，但官方推理端点可达。"
            ),
            message="连接成功。",
        )


def test_admin_service_configuration_lists_presets_and_never_returns_secret() -> None:
    app = create_app(Settings(app_env="test", _env_file=None))
    providers = Providers()
    app.state.services.ai_provider_service = providers
    app.dependency_overrides[get_current_admin] = lambda: ADMIN

    with TestClient(app) as client:
        initial = client.get("/api/admin/ai-providers")
        configured = client.put(
            "/api/admin/ai-providers/volcengine",
            json={
                "model": "ep-20260401120000-test",
                "api_key": "secret-value",
            },
        )
        rotated = client.put(
            "/api/admin/ai-providers/volcengine",
            json={"api_key": "rotated-secret"},
        )
        ds = client.put(
            "/api/admin/ai-providers/deepseek",
            json={"api_key": "ds-secret", "activate": False},
        )
        activated = client.post("/api/admin/ai-providers/deepseek/activate")
        cleared = client.delete("/api/admin/ai-providers/deepseek")

    assert initial.status_code == 200
    initial_data = initial.json()["data"]
    assert initial_data["agent_available"] is True
    assert [item["engine"] for item in initial_data["items"]] == [
        "volcengine",
        "deepseek",
        "openai",
    ]
    assert [len(item["presets"]) for item in initial_data["items"]] == [3, 1, 1]
    assert not any(item["credential_configured"] for item in initial_data["items"])

    assert configured.status_code == 200
    payload = configured.json()["data"]
    assert payload["engine"] == "volcengine"
    assert payload["preset_id"] == "volcengine-ark-v3"
    assert payload["supports_vision"] is True
    assert payload["is_active"] is True
    assert payload["credential_configured"] is True
    assert "api_key" not in payload
    assert "ciphertext" not in configured.text
    assert providers.received_secrets["volcengine"] == "rotated-secret"
    assert providers.received_secrets["deepseek"] == "ds-secret"
    assert rotated.status_code == 200
    assert "rotated-secret" not in rotated.text
    assert ds.json()["data"]["is_active"] is False
    assert activated.status_code == 200
    assert activated.json()["data"]["is_active"] is True
    assert cleared.status_code == 204


def test_ai_provider_routes_reject_non_admin_and_removed_legacy_endpoints() -> None:
    app = create_app(Settings(app_env="test", _env_file=None))
    providers = Providers()
    app.state.services.ai_provider_service = providers
    app.dependency_overrides[get_current_user] = lambda: USER

    with TestClient(app) as client:
        assert client.get("/api/admin/ai-providers").status_code == 403
        assert (
            client.put(
                "/api/admin/ai-providers/openai",
                json={"api_key": "k"},
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/api/admin/ai-providers/test",
                json={"engine": "openai", "api_key": "k"},
            ).status_code
            == 403
        )
        assert client.post("/api/admin/ai-providers/openai/activate").status_code == 403
        assert client.delete("/api/admin/ai-providers/openai").status_code == 403

    app.dependency_overrides[get_current_admin] = lambda: ADMIN
    with TestClient(app) as client:
        assert client.get("/api/admin/ai-providers/models/openrouter").status_code in {
            404,
            405,
            422,
        }
        assert client.get("/api/admin/ai-providers/presets").status_code == 405
        assert client.post("/api/admin/ai-providers/openai/fallback").status_code == 404


def test_connection_probe_handles_draft_and_saved_profiles_without_leaking_key(
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    app = create_app(Settings(app_env="test", _env_file=None))
    providers = Providers()
    app.state.services.ai_provider_service = providers
    app.dependency_overrides[get_current_admin] = lambda: ADMIN

    with TestClient(app) as client:
        draft_resp = client.post(
            "/api/admin/ai-providers/test",
            json={
                "engine": "volcengine",
                "preset_id": "volcengine-coding-v3",
                "model": "ark-code-latest",
                "api_key": "super-secret-draft-key",
            },
        )
        client.put(
            "/api/admin/ai-providers/deepseek",
            json={"api_key": "super-secret-ds-key"},
        )
        saved_resp = client.post(
            "/api/admin/ai-providers/test",
            json={"engine": "deepseek"},
        )
        unconfigured_resp = client.post(
            "/api/admin/ai-providers/test",
            json={"engine": "openai"},
        )

    assert draft_resp.status_code == 200
    draft_data = draft_resp.json()["data"]
    assert draft_data["ok"] is True
    assert draft_data["status"] == "models_unsupported_chat_ok"
    assert draft_data["models_endpoint_supported"] is False
    assert draft_data["chat_endpoint_reachable"] is True
    assert draft_data["supports_vision"] is False
    assert "super-secret-draft-key" not in draft_resp.text
    assert "super-secret-draft-key" not in caplog.text

    assert saved_resp.status_code == 200
    saved_data = saved_resp.json()["data"]
    assert saved_data["status"] == "ok"
    assert saved_data["supports_vision"] is False
    assert saved_data["structured_output_mode"] == "json_object"
    assert "super-secret-ds-key" not in saved_resp.text
    assert "super-secret-ds-key" not in caplog.text

    assert unconfigured_resp.status_code == 422
    assert unconfigured_resp.json()["code"] == "invalid_ai_provider_profile"
