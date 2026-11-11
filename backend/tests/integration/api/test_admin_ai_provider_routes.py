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
    AiProviderConnectionTestResult,
    AiProviderError,
    AiProviderErrorCode,
    AiProviderProfile,
)
from app.services.ai_provider_presets import (
    OFFICIAL_PROVIDER_PRESETS,
    model_supports_vision,
    preset_for_profile,
    structured_output_mode_for_engine,
)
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
        self.received_secret: str | None = None
        self.last_test_payload: dict[str, object] | None = None

    async def list_presets(self, actor: CurrentUser):
        assert actor == ADMIN
        return OFFICIAL_PROVIDER_PRESETS

    async def list_profiles(self, actor: CurrentUser):
        assert actor == ADMIN
        return tuple(self.items.values())

    async def agent_available(self, actor: CurrentUser) -> bool:
        assert actor == ADMIN
        return True

    async def create_profile(self, actor: CurrentUser, **values: object):
        assert actor == ADMIN
        self.received_secret = str(values.pop("api_key"))
        profile = AiProviderProfile(
            **values,  # type: ignore[arg-type]
            credential_ciphertext=b"ciphertext",
            credential_key_id="fernet-test",
            is_active=False,
            is_fallback=False,
            created_at=NOW,
            updated_at=NOW,
        )
        self.items[profile.key] = profile
        return profile

    async def update_profile(self, actor: CurrentUser, key: str, **values: object):
        assert actor == ADMIN
        self.received_secret = (
            str(values["api_key"]) if values["api_key"] is not None else None
        )
        current = self.items[key]
        result = replace(current, display_name=str(values["display_name"]))
        self.items[key] = result
        return result

    async def activate_profile(self, actor: CurrentUser, key: str):
        assert actor == ADMIN
        self.items = {
            item_key: replace(
                item,
                is_active=item_key == key,
                is_fallback=False if item_key == key else item.is_fallback,
            )
            for item_key, item in self.items.items()
        }
        return self.items[key]

    async def set_fallback_profile(self, actor: CurrentUser, key: str):
        assert actor == ADMIN
        current = self.items.get(key)
        if current is None:
            raise AiProviderError(AiProviderErrorCode.NOT_FOUND)
        if current.is_active:
            raise AiProviderError(AiProviderErrorCode.CONFLICT)
        self.items = {
            item_key: replace(item, is_fallback=item_key == key)
            for item_key, item in self.items.items()
        }
        return self.items[key]

    async def clear_fallback_profile(self, actor: CurrentUser, key: str):
        assert actor == ADMIN
        current = self.items.get(key)
        if current is None:
            raise AiProviderError(AiProviderErrorCode.NOT_FOUND)
        updated = replace(current, is_fallback=False)
        self.items[key] = updated
        return updated

    async def delete_profile(self, actor: CurrentUser, key: str) -> None:
        assert actor == ADMIN
        self.items.pop(key)

    async def test_connection(
        self, actor: CurrentUser, **values: object
    ) -> AiProviderConnectionTestResult:
        assert actor == ADMIN
        self.last_test_payload = dict(values)
        provider_key = values.get("provider_key")
        engine = values.get("engine")
        base_url = values.get("base_url")
        model = values.get("model")
        api_key = values.get("api_key")
        if provider_key is not None:
            current = self.items.get(str(provider_key))
            if current is None:
                raise AiProviderError(AiProviderErrorCode.NOT_FOUND)
            if (
                (engine is not None and engine != current.engine)
                or (base_url is not None and base_url != current.base_url)
            ) and not api_key:
                raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)
            engine = engine or current.engine
            base_url = base_url or current.base_url
            model = model or current.model
        assert engine is not None and model is not None
        preset = preset_for_profile(engine, base_url)  # type: ignore[arg-type]
        supports_vision = model_supports_vision(
            engine,
            str(model),
            base_url=str(base_url) if base_url is not None else None,  # type: ignore[arg-type]
        )
        models_supported = bool(preset.supports_models_endpoint) if preset else False
        return AiProviderConnectionTestResult(
            ok=True,
            status="ok" if models_supported else "models_unsupported_chat_ok",
            http_status=200,
            preset_id=preset.id if preset else None,
            supports_vision=supports_vision,
            structured_output_mode=structured_output_mode_for_engine(engine),  # type: ignore[arg-type]
            models_endpoint_supported=models_supported,
            chat_endpoint_reachable=True,
            discovered_models=("doubao-seed-2-0-lite",) if models_supported else (),
            latency_ms=42,
            vision_notice=(
                "支持多模态图像输入，可执行全量视频与文档 Skill。"
                if supports_vision
                else "当前模型为纯文本模型，仅支持剧本与文档类 Skill。"
            ),
            capability_notice=(
                "官方推理与模型列表端点均可达。"
                if models_supported
                else "当前端点不支持 GET /models，但官方推理端点可达。"
            ),
            message="连接成功。",
        )


def test_admin_crud_never_returns_ai_provider_secret() -> None:
    app = create_app(Settings(app_env="test"))
    providers = Providers()
    app.state.services.ai_provider_service = providers
    app.dependency_overrides[get_current_admin] = lambda: ADMIN

    with TestClient(app) as client:
        created = client.post(
            "/api/admin/ai-providers",
            json={
                "key": "ark-main",
                "display_name": "Volcengine Ark",
                "engine": "volcengine",
                "auth_mode": "api_key",
                "base_url": "https://ark.cn-beijing.volces.com/api/v3",
                "model": "ep-20260401120000-test",
                "api_key": "secret-value",
            },
        )
        listed = client.get("/api/admin/ai-providers")
        updated = client.patch(
            "/api/admin/ai-providers/ark-main",
            json={"display_name": "Ark Rotated", "api_key": "rotated-secret"},
        )
        activated = client.post("/api/admin/ai-providers/ark-main/activate")

    assert created.status_code == 201
    assert created.headers["location"] == "/api/admin/ai-providers/ark-main"
    payload = created.json()["data"]
    assert payload["preset_id"] == "volcengine-ark-v3"
    assert payload["supports_vision"] is True
    assert payload["supports_models_endpoint"] is True
    assert payload["structured_output_mode"] == "json_schema"
    assert payload["is_fallback"] is False
    assert providers.received_secret == "rotated-secret"
    assert "api_key" not in payload
    assert "ciphertext" not in created.text
    assert updated.status_code == 200
    assert "rotated-secret" not in updated.text
    assert "api_key" not in updated.json()["data"]
    assert listed.json()["data"]["agent_available"] is True
    assert activated.json()["data"]["is_active"] is True


def test_ai_provider_routes_reject_non_admin() -> None:
    app = create_app(Settings(app_env="test"))
    providers = Providers()
    app.state.services.ai_provider_service = providers
    app.dependency_overrides[get_current_user] = lambda: USER

    with TestClient(app) as client:
        assert client.get("/api/admin/ai-providers").status_code == 403
        assert client.get("/api/admin/ai-providers/presets").status_code == 403
        assert (
            client.post(
                "/api/admin/ai-providers/test",
                json={
                    "engine": "openai",
                    "auth_mode": "api_key",
                    "base_url": "https://api.openai.com/v1",
                    "model": "gpt-4o",
                    "api_key": "k",
                },
            ).status_code
            == 403
        )
        fallback_resp = client.post("/api/admin/ai-providers/ark-main/fallback")

    assert fallback_resp.status_code == 403
    assert fallback_resp.json()["code"] == "forbidden"


def test_presets_endpoint_returns_official_catalog_and_openrouter_removed() -> None:
    app = create_app(Settings(app_env="test", _env_file=None))
    app.state.services.ai_provider_service = Providers()
    app.dependency_overrides[get_current_admin] = lambda: ADMIN

    with TestClient(app) as client:
        openrouter_resp = client.get("/api/admin/ai-providers/models/openrouter")
        presets_resp = client.get("/api/admin/ai-providers/presets")

    assert openrouter_resp.status_code == 404
    assert presets_resp.status_code == 200
    items = presets_resp.json()["data"]["items"]
    assert [item["id"] for item in items] == [
        "volcengine-ark-v3",
        "volcengine-coding-v3",
        "volcengine-agent-v3",
        "deepseek-official",
        "openai-official",
    ]
    coding = next(item for item in items if item["id"] == "volcengine-coding-v3")
    assert coding["base_url"] == "https://ark.cn-beijing.volces.com/api/coding/v3"
    assert coding["supports_models_endpoint"] is False
    assert coding["structured_output_mode"] == "json_schema"
    assert "Coding Plan" in coding["key_isolation_notice"]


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
                "auth_mode": "api_key",
                "base_url": "https://ark.cn-beijing.volces.com/api/coding/v3",
                "model": "ark-code-latest",
                "api_key": "super-secret-draft-key",
            },
        )
        client.post(
            "/api/admin/ai-providers",
            json={
                "key": "ds-text",
                "display_name": "DeepSeek Chat",
                "engine": "deepseek",
                "auth_mode": "api_key",
                "base_url": "https://api.deepseek.com",
                "model": "deepseek-chat",
                "api_key": "super-secret-ds-key",
            },
        )
        saved_resp = client.post(
            "/api/admin/ai-providers/test",
            json={"provider_key": "ds-text"},
        )
        dest_change_resp = client.post(
            "/api/admin/ai-providers/test",
            json={
                "provider_key": "ds-text",
                "engine": "openai",
                "base_url": "https://api.openai.com/v1",
                "model": "gpt-4o",
            },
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

    assert dest_change_resp.status_code == 422
    assert dest_change_resp.json()["code"] == "invalid_ai_provider_profile"


def test_fallback_routes_enforce_active_conflict() -> None:
    app = create_app(Settings(app_env="test", _env_file=None))
    providers = Providers()
    app.state.services.ai_provider_service = providers
    app.dependency_overrides[get_current_admin] = lambda: ADMIN

    with TestClient(app) as client:
        client.post(
            "/api/admin/ai-providers",
            json={
                "key": "primary",
                "display_name": "Primary",
                "engine": "openai",
                "auth_mode": "api_key",
                "base_url": "https://api.openai.com/v1",
                "model": "gpt-4o",
                "api_key": "secret-1",
            },
        )
        client.post(
            "/api/admin/ai-providers",
            json={
                "key": "backup",
                "display_name": "Backup",
                "engine": "deepseek",
                "auth_mode": "api_key",
                "base_url": "https://api.deepseek.com",
                "model": "deepseek-chat",
                "api_key": "secret-2",
            },
        )
        client.post("/api/admin/ai-providers/primary/activate")

        conflict = client.post("/api/admin/ai-providers/primary/fallback")
        marked = client.post("/api/admin/ai-providers/backup/fallback")
        cleared = client.delete("/api/admin/ai-providers/backup/fallback")

    assert conflict.status_code == 409
    assert conflict.json()["code"] == "ai_provider_conflict"
    assert marked.status_code == 200
    assert marked.json()["data"]["is_fallback"] is True
    assert cleared.status_code == 200
    assert cleared.json()["data"]["is_fallback"] is False
