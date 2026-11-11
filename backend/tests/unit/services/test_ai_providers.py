from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime
from uuid import UUID

import pytest
from app.services import ai_provider_models
from app.services.ai_provider_presets import (
    OFFICIAL_PROVIDER_PRESETS,
    model_supports_vision,
    normalize_official_base_url,
    preset_for_profile,
)
from app.services.ai_providers import (
    AiProviderAuthMode,
    AiProviderEngine,
    AiProviderError,
    AiProviderErrorCode,
    AiProviderProfile,
    AiProviderService,
    DuplicateAiProviderKeyError,
)
from app.services.auth.models import CurrentUser, UserRole

NOW = datetime(2026, 8, 13, tzinfo=UTC)
ADMIN = CurrentUser(
    UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"),
    "admin",
    "admin@example.com",
    UserRole.ADMIN,
    NOW,
    NOW,
)
USER = replace(
    ADMIN,
    id=UUID("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"),
    role=UserRole.USER,
)


class Cipher:
    key_id = "fernet-test"

    def encrypt(self, provider_key: str, secret: str) -> bytes:
        return f"{provider_key}:{secret}".encode()

    def decrypt(self, provider_key: str, ciphertext: bytes, key_id: str) -> str:
        if key_id != self.key_id:
            raise ValueError("key id mismatch")
        raw = ciphertext.decode()
        prefix = f"{provider_key}:"
        if not raw.startswith(prefix):
            raise ValueError("binding mismatch")
        return raw[len(prefix) :]


class Availability:
    async def is_available(self, now: datetime) -> bool:
        assert now == NOW
        return True


class Repository:
    def __init__(self) -> None:
        self.items: dict[str, AiProviderProfile] = {}

    async def list_profiles(self) -> tuple[AiProviderProfile, ...]:
        return tuple(self.items.values())

    async def get_profile(self, key: str) -> AiProviderProfile | None:
        return self.items.get(key)

    async def get_active_profile(self) -> AiProviderProfile | None:
        return next((item for item in self.items.values() if item.is_active), None)

    async def get_fallback_profile(self) -> AiProviderProfile | None:
        return next((item for item in self.items.values() if item.is_fallback), None)

    async def create_profile(self, **values: object) -> AiProviderProfile:
        key = str(values["key"])
        if key in self.items:
            raise DuplicateAiProviderKeyError
        now = values["now"]
        profile = AiProviderProfile(
            key=key,
            display_name=str(values["display_name"]),
            engine=values["engine"],  # type: ignore[arg-type]
            auth_mode=values["auth_mode"],  # type: ignore[arg-type]
            base_url=values["base_url"],  # type: ignore[arg-type]
            model=str(values["model"]),
            credential_ciphertext=values["credential_ciphertext"],  # type: ignore[arg-type]
            credential_key_id=values["credential_key_id"],  # type: ignore[arg-type]
            is_active=False,
            is_fallback=False,
            created_at=now,  # type: ignore[arg-type]
            updated_at=now,  # type: ignore[arg-type]
        )
        self.items[key] = profile
        return profile

    async def update_profile(
        self, key: str, **values: object
    ) -> AiProviderProfile | None:
        current = self.items.get(key)
        if current is None:
            return None
        changes: dict[str, object] = {"updated_at": values["now"]}
        for field in ("display_name", "engine", "auth_mode", "model"):
            if values[field] is not None:
                changes[field] = values[field]
        if values["base_url_changed"]:
            changes["base_url"] = values["base_url"]
        if values["credential_changed"]:
            changes["credential_ciphertext"] = values["credential_ciphertext"]
            changes["credential_key_id"] = values["credential_key_id"]
        result = replace(current, **changes)
        self.items[key] = result
        return result

    async def activate_profile(
        self, key: str, *, now: datetime
    ) -> AiProviderProfile | None:
        if key not in self.items:
            return None
        self.items = {
            item_key: replace(
                item,
                is_active=item_key == key,
                is_fallback=False if item_key == key else item.is_fallback,
                updated_at=now,
            )
            for item_key, item in self.items.items()
        }
        return self.items[key]

    async def set_fallback_profile(
        self, key: str, *, now: datetime
    ) -> AiProviderProfile | None:
        if key not in self.items:
            return None
        self.items = {
            item_key: replace(
                item,
                is_fallback=item_key == key,
                updated_at=now,
            )
            for item_key, item in self.items.items()
        }
        return self.items[key]

    async def clear_fallback_profile(
        self, key: str, *, now: datetime
    ) -> AiProviderProfile | None:
        current = self.items.get(key)
        if current is None:
            return None
        if current.is_fallback:
            current = replace(current, is_fallback=False, updated_at=now)
            self.items[key] = current
        return current

    async def delete_profile(self, key: str) -> bool:
        return self.items.pop(key, None) is not None


def service(repository: Repository) -> AiProviderService:
    return AiProviderService(
        repository, Cipher(), now=lambda: NOW, availability=Availability()
    )


def test_only_official_three_engines_and_api_key_auth_are_supported() -> None:
    assert set(AiProviderEngine) == {
        AiProviderEngine.VOLCENGINE,
        AiProviderEngine.DEEPSEEK,
        AiProviderEngine.OPENAI,
    }
    assert set(AiProviderAuthMode) == {AiProviderAuthMode.API_KEY}
    assert not hasattr(ai_provider_models, "LOCAL_CODEX_PROVIDER_KEY")


def test_presets_catalog_defines_official_endpoints_and_ark_url_normalization() -> None:
    by_id = {preset.id: preset for preset in OFFICIAL_PROVIDER_PRESETS}
    assert set(by_id) == {
        "volcengine-ark-v3",
        "volcengine-coding-v3",
        "volcengine-agent-v3",
        "deepseek-official",
        "openai-official",
    }
    assert (
        by_id["volcengine-ark-v3"].base_url
        == "https://ark.cn-beijing.volces.com/api/v3"
    )
    assert by_id["volcengine-ark-v3"].supports_models_endpoint is True
    assert by_id["volcengine-ark-v3"].structured_output_mode == "json_schema"
    assert (
        by_id["volcengine-coding-v3"].base_url
        == "https://ark.cn-beijing.volces.com/api/coding/v3"
    )
    assert by_id["volcengine-coding-v3"].supports_models_endpoint is False
    assert (
        by_id["volcengine-agent-v3"].base_url
        == "https://ark.cn-beijing.volces.com/api/plan/v3"
    )
    assert by_id["volcengine-agent-v3"].supports_models_endpoint is False
    assert by_id["deepseek-official"].base_url == "https://api.deepseek.com"
    assert by_id["deepseek-official"].structured_output_mode == "json_object"
    assert by_id["openai-official"].base_url == "https://api.openai.com/v1"
    assert by_id["openai-official"].structured_output_mode == "json_schema"

    assert (
        normalize_official_base_url(
            AiProviderEngine.VOLCENGINE,
            "https://ark.cn-beijing.volces.com/api/v3/",
        )
        == "https://ark.cn-beijing.volces.com/api/v3"
    )
    assert (
        normalize_official_base_url(
            AiProviderEngine.VOLCENGINE,
            "https://ark.cn-beijing.volces.com/api/coding/v3/",
        )
        == "https://ark.cn-beijing.volces.com/api/coding/v3"
    )
    assert (
        normalize_official_base_url(
            AiProviderEngine.VOLCENGINE,
            "https://ark.cn-beijing.volces.com/api/plan/v3/",
        )
        == "https://ark.cn-beijing.volces.com/api/plan/v3"
    )
    assert (
        normalize_official_base_url(
            AiProviderEngine.DEEPSEEK,
            "https://api.deepseek.com/v1/",
        )
        == "https://api.deepseek.com"
    )
    assert (
        normalize_official_base_url(
            AiProviderEngine.OPENAI,
            "https://api.openai.com/",
        )
        == "https://api.openai.com/v1"
    )
    coding = preset_for_profile(
        AiProviderEngine.VOLCENGINE,
        "https://ark.cn-beijing.volces.com/api/coding/v3",
    )
    assert coding is not None
    assert coding.id == "volcengine-coding-v3"


@pytest.mark.parametrize(
    ("engine", "bad_url"),
    (
        (AiProviderEngine.VOLCENGINE, "https://ark.cn-beijing.volces.com/api/v3/v1"),
        (AiProviderEngine.VOLCENGINE, "https://openrouter.ai/api/v1"),
        (AiProviderEngine.DEEPSEEK, "https://relay.example.com/v1"),
        (AiProviderEngine.OPENAI, "https://api.example.com/v1"),
        (AiProviderEngine.OPENAI, "http://api.openai.com/v1"),
        (AiProviderEngine.OPENAI, "https://user:pass@api.openai.com/v1"),
        (AiProviderEngine.OPENAI, "https://api.openai.com/v1?token=secret"),
    ),
)
def test_rejects_unofficial_and_unsafe_endpoints(
    engine: AiProviderEngine,
    bad_url: str,
) -> None:
    with pytest.raises(AiProviderError) as error:
        normalize_official_base_url(engine, bad_url)
    assert error.value.code is AiProviderErrorCode.INVALID_PROFILE


@pytest.mark.asyncio
async def test_volcengine_profile_supports_three_endpoints_and_custom_ep_model_id() -> (
    None
):
    repository = Repository()
    providers = service(repository)

    ark = await providers.create_profile(
        ADMIN,
        key="ark-payg",
        display_name=" 方舟 按量 ",
        engine=AiProviderEngine.VOLCENGINE,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://ark.cn-beijing.volces.com/api/v3/",
        model="ep-20260401120000-abcde",
        api_key="ark-secret",
    )
    coding = await providers.create_profile(
        ADMIN,
        key="ark-coding",
        display_name="方舟 Coding",
        engine=AiProviderEngine.VOLCENGINE,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://ark.cn-beijing.volces.com/api/coding/v3",
        model="ark-code-latest",
        api_key="coding-secret",
    )
    agent = await providers.create_profile(
        ADMIN,
        key="ark-agent",
        display_name="方舟 Agent",
        engine=AiProviderEngine.VOLCENGINE,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://ark.cn-beijing.volces.com/api/plan/v3/",
        model="doubao-seed-2-0-lite",
        api_key="agent-secret",
    )

    assert ark.display_name == "方舟 按量"
    assert ark.base_url == "https://ark.cn-beijing.volces.com/api/v3"
    assert ark.model == "ep-20260401120000-abcde"
    assert ark.credential_ciphertext == b"ark-payg:ark-secret"
    assert coding.base_url == "https://ark.cn-beijing.volces.com/api/coding/v3"
    assert agent.base_url == "https://ark.cn-beijing.volces.com/api/plan/v3"
    active = await providers.activate_profile(ADMIN, ark.key)
    assert active.is_active is True
    assert await providers.agent_available(ADMIN) is True


@pytest.mark.asyncio
async def test_deepseek_allows_text_and_vision_models_and_classifies_vision() -> None:
    providers = service(Repository())

    text_profile = await providers.create_profile(
        ADMIN,
        key="deepseek-text",
        display_name="DeepSeek Text",
        engine=AiProviderEngine.DEEPSEEK,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://api.deepseek.com/",
        model="deepseek-chat",
        api_key="ds-secret",
    )
    vision_profile = await providers.create_profile(
        ADMIN,
        key="deepseek-vision",
        display_name="DeepSeek Vision",
        engine=AiProviderEngine.DEEPSEEK,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://api.deepseek.com/v1",
        model="deepseek-v4-flash-vision-exp",
        api_key="ds-secret-2",
    )

    assert text_profile.base_url == "https://api.deepseek.com"
    assert text_profile.model == "deepseek-chat"
    assert vision_profile.base_url == "https://api.deepseek.com"
    assert model_supports_vision(AiProviderEngine.DEEPSEEK, "deepseek-chat") is False
    assert (
        model_supports_vision(AiProviderEngine.DEEPSEEK, "deepseek-reasoner") is False
    )
    assert (
        model_supports_vision(AiProviderEngine.DEEPSEEK, "deepseek-v4-flash-vision-exp")
        is True
    )
    assert (
        model_supports_vision(AiProviderEngine.VOLCENGINE, "doubao-seed-2-0-lite")
        is True
    )
    assert (
        model_supports_vision(AiProviderEngine.VOLCENGINE, "ep-20260401120000-abcde")
        is True
    )
    assert (
        model_supports_vision(AiProviderEngine.VOLCENGINE, "deepseek-v3-250324")
        is False
    )
    assert model_supports_vision(AiProviderEngine.OPENAI, "gpt-4o-mini") is True
    assert model_supports_vision(AiProviderEngine.OPENAI, "o3-mini") is False


@pytest.mark.asyncio
async def test_api_key_update_preserves_blank_and_rotates_new_secret() -> None:
    repository = Repository()
    providers = service(repository)
    created = await providers.create_profile(
        ADMIN,
        key="openai-main",
        display_name="OpenAI Main",
        engine=AiProviderEngine.OPENAI,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
        api_key="first-secret",
    )

    preserved = await providers.update_profile(
        ADMIN,
        created.key,
        display_name="Renamed",
        engine=None,
        auth_mode=None,
        base_url=None,
        base_url_changed=False,
        model="gpt-4.1",
        api_key=None,
    )
    rotated = await providers.update_profile(
        ADMIN,
        created.key,
        display_name=None,
        engine=None,
        auth_mode=None,
        base_url=None,
        base_url_changed=False,
        model=None,
        api_key="second-secret",
    )

    assert preserved.display_name == "Renamed"
    assert preserved.model == "gpt-4.1"
    assert preserved.credential_ciphertext == b"openai-main:first-secret"
    assert rotated.credential_ciphertext == b"openai-main:second-secret"
    assert rotated.credential_key_id == Cipher.key_id


@pytest.mark.asyncio
async def test_destination_change_requires_an_explicit_new_credential() -> None:
    repository = Repository()
    providers = service(repository)
    await providers.create_profile(
        ADMIN,
        key="ark",
        display_name="Ark",
        engine=AiProviderEngine.VOLCENGINE,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://ark.cn-beijing.volces.com/api/v3",
        model="doubao-seed-2-0-lite",
        api_key="payg-secret",
    )

    with pytest.raises(AiProviderError) as error:
        await providers.update_profile(
            ADMIN,
            "ark",
            display_name=None,
            engine=None,
            auth_mode=None,
            base_url="https://ark.cn-beijing.volces.com/api/coding/v3",
            base_url_changed=True,
            model=None,
            api_key=None,
        )
    assert error.value.code is AiProviderErrorCode.INVALID_PROFILE
    assert (
        repository.items["ark"].base_url == "https://ark.cn-beijing.volces.com/api/v3"
    )

    switched = await providers.update_profile(
        ADMIN,
        "ark",
        display_name=None,
        engine=None,
        auth_mode=None,
        base_url="https://ark.cn-beijing.volces.com/api/coding/v3",
        base_url_changed=True,
        model="ark-code-latest",
        api_key="coding-secret",
    )
    assert switched.base_url == "https://ark.cn-beijing.volces.com/api/coding/v3"
    assert switched.credential_ciphertext == b"ark:coding-secret"


@pytest.mark.asyncio
async def test_forbids_non_admin_and_active_delete() -> None:
    repository = Repository()
    providers = service(repository)
    with pytest.raises(AiProviderError) as forbidden:
        await providers.list_profiles(USER)
    assert forbidden.value.code is AiProviderErrorCode.FORBIDDEN

    created = await providers.create_profile(
        ADMIN,
        key="openai-active",
        display_name="OpenAI Active",
        engine=AiProviderEngine.OPENAI,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
        api_key="secret",
    )
    await providers.activate_profile(ADMIN, created.key)
    with pytest.raises(AiProviderError) as active_delete:
        await providers.delete_profile(ADMIN, created.key)
    assert active_delete.value.code is AiProviderErrorCode.ACTIVE_DELETE


@pytest.mark.asyncio
async def test_fallback_profile_lifecycle_and_active_exclusivity() -> None:
    repository = Repository()
    providers = service(repository)
    primary = await providers.create_profile(
        ADMIN,
        key="primary",
        display_name="Primary",
        engine=AiProviderEngine.OPENAI,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
        api_key="secret-1",
    )
    backup_1 = await providers.create_profile(
        ADMIN,
        key="backup-1",
        display_name="Backup 1",
        engine=AiProviderEngine.VOLCENGINE,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://ark.cn-beijing.volces.com/api/v3",
        model="doubao-seed-2-0-lite",
        api_key="secret-2",
    )
    backup_2 = await providers.create_profile(
        ADMIN,
        key="backup-2",
        display_name="Backup 2",
        engine=AiProviderEngine.DEEPSEEK,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://api.deepseek.com",
        model="deepseek-chat",
        api_key="secret-3",
    )
    await providers.activate_profile(ADMIN, primary.key)

    with pytest.raises(AiProviderError) as conflict:
        await providers.set_fallback_profile(ADMIN, primary.key)
    assert conflict.value.code is AiProviderErrorCode.CONFLICT

    fb1 = await providers.set_fallback_profile(ADMIN, backup_1.key)
    assert fb1.is_fallback is True
    assert fb1.is_active is False

    fb2 = await providers.set_fallback_profile(ADMIN, backup_2.key)
    assert fb2.is_fallback is True
    assert repository.items["backup-1"].is_fallback is False

    # Promoting fallback profile cleanly activates it and clears its fallback flag.
    promoted = await providers.activate_profile(ADMIN, backup_2.key)
    assert promoted.is_active is True
    assert promoted.is_fallback is False
    assert repository.items["primary"].is_active is False

    fb_back = await providers.set_fallback_profile(ADMIN, backup_1.key)
    assert fb_back.is_fallback is True
    cleared = await providers.clear_fallback_profile(ADMIN, backup_1.key)
    assert cleared.is_fallback is False
    assert await repository.get_fallback_profile() is None


@pytest.mark.asyncio
async def test_connection_probe_decrypts_saved_secret() -> None:
    import httpx
    from app.integrations.ai_api.catalog import OfficialAiProviderProbe

    seen_auth: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_auth.append(request.headers["authorization"])
        if request.url.path.endswith("/models"):
            return httpx.Response(200, json={"data": [{"id": "gpt-4o"}]})
        return httpx.Response(200, json={"choices": [{"message": {"content": "OK"}}]})

    repository = Repository()
    providers = AiProviderService(
        repository,
        Cipher(),
        now=lambda: NOW,
        availability=Availability(),
        probe=OfficialAiProviderProbe(transport=httpx.MockTransport(handler)),
    )
    await providers.create_profile(
        ADMIN,
        key="oai",
        display_name="OpenAI",
        engine=AiProviderEngine.OPENAI,
        auth_mode=AiProviderAuthMode.API_KEY,
        base_url="https://api.openai.com/v1",
        model="gpt-4o",
        api_key="stored-secret-token",
    )

    result = await providers.test_connection(ADMIN, provider_key="oai")
    assert result.ok is True
    assert seen_auth == ["Bearer stored-secret-token", "Bearer stored-secret-token"]

    with pytest.raises(AiProviderError) as error:
        await providers.test_connection(
            ADMIN,
            provider_key="oai",
            engine=AiProviderEngine.DEEPSEEK,
            base_url="https://api.deepseek.com",
            model="deepseek-chat",
        )
    assert error.value.code is AiProviderErrorCode.INVALID_PROFILE
