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


async def test_missing_channel_key_keeps_listing_but_blocks_probes_and_writes():
    repository = Repository()
    service = AiProviderService(
        repository, None, availability=Availability(), now=lambda: NOW
    )
    assert len(await service.list_services(ADMIN)) == 3
    assert not await service.agent_available(ADMIN)
    for operation in (service.configure_service, service.test_connection):
        with pytest.raises(AiProviderError) as error:
            await operation(ADMIN, engine=AiProviderEngine.OPENAI, api_key="input")
        assert error.value.code == AiProviderErrorCode.INVALID_PROFILE
    assert not repository.items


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

    async def upsert_profile(
        self,
        *,
        key: str,
        display_name: str,
        engine: AiProviderEngine,
        auth_mode: AiProviderAuthMode,
        base_url: str,
        model: str,
        credential_ciphertext: bytes,
        credential_key_id: str,
        activate: bool,
        now: datetime,
    ) -> AiProviderProfile:
        if activate:
            self.items = {
                item_key: replace(item, is_active=False, updated_at=now)
                if item_key != key
                else item
                for item_key, item in self.items.items()
            }
        existing = self.items.get(key)
        profile = AiProviderProfile(
            key=key,
            display_name=display_name,
            engine=engine,
            auth_mode=auth_mode,
            base_url=base_url,
            model=model,
            credential_ciphertext=credential_ciphertext,
            credential_key_id=credential_key_id,
            is_active=(
                activate or (existing.is_active if existing is not None else False)
            ),
            created_at=existing.created_at if existing is not None else now,
            updated_at=now,
        )
        self.items[key] = profile
        return profile

    async def activate_profile(
        self, key: str, *, now: datetime
    ) -> AiProviderProfile | None:
        if key not in self.items:
            return None
        self.items = {
            item_key: replace(
                item,
                is_active=item_key == key,
                updated_at=now,
            )
            for item_key, item in self.items.items()
        }
        return self.items[key]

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
async def test_list_services_defaults_and_configures_with_api_key_only() -> None:
    repository = Repository()
    providers = service(repository)

    initial = await providers.list_services(ADMIN)
    assert [item.engine for item in initial] == [
        AiProviderEngine.VOLCENGINE,
        AiProviderEngine.DEEPSEEK,
        AiProviderEngine.OPENAI,
    ]
    assert all(
        not item.credential_configured and not item.is_active for item in initial
    )
    assert [len(item.presets) for item in initial] == [3, 1, 1]
    assert initial[0].preset_id == "volcengine-ark-v3"
    assert initial[0].model == "doubao-seed-2-0-lite"
    assert initial[1].model == "deepseek-chat"
    assert initial[2].model == "gpt-4.1-mini"

    saved = await providers.configure_service(
        ADMIN,
        AiProviderEngine.DEEPSEEK,
        api_key="ds-secret",
    )
    assert saved.credential_configured is True
    assert saved.is_active is True
    assert saved.base_url == "https://api.deepseek.com"
    assert saved.model == "deepseek-chat"
    assert repository.items["deepseek"].credential_ciphertext == b"deepseek:ds-secret"
    assert await providers.agent_available(ADMIN) is True


@pytest.mark.asyncio
async def test_volcengine_preset_switching_requires_key_and_supports_ep_model_id() -> (
    None
):
    repository = Repository()
    providers = service(repository)

    payg = await providers.configure_service(
        ADMIN,
        AiProviderEngine.VOLCENGINE,
        preset_id="volcengine-ark-v3",
        model="ep-20260401120000-abcde",
        api_key="payg-secret",
    )
    assert payg.supports_vision is True
    assert payg.base_url == "https://ark.cn-beijing.volces.com/api/v3"

    with pytest.raises(AiProviderError) as missing_key:
        await providers.configure_service(
            ADMIN,
            AiProviderEngine.VOLCENGINE,
            preset_id="volcengine-coding-v3",
        )
    assert missing_key.value.code is AiProviderErrorCode.INVALID_PROFILE

    coding = await providers.configure_service(
        ADMIN,
        AiProviderEngine.VOLCENGINE,
        preset_id="volcengine-coding-v3",
        api_key="coding-secret",
    )
    assert coding.base_url == "https://ark.cn-beijing.volces.com/api/coding/v3"
    assert coding.model == "ark-code-latest"
    assert coding.supports_vision is False

    # Wrong-engine preset is rejected
    with pytest.raises(AiProviderError) as mismatch:
        await providers.configure_service(
            ADMIN,
            AiProviderEngine.VOLCENGINE,
            preset_id="openai-official",
            api_key="bad",
        )
    assert mismatch.value.code is AiProviderErrorCode.INVALID_PROFILE


def test_model_vision_classification_rules() -> None:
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
async def test_api_key_update_preserves_blank_and_rotates_and_clears_cleanly() -> None:
    repository = Repository()
    providers = service(repository)

    with pytest.raises(AiProviderError) as forbidden:
        await providers.list_services(USER)
    assert forbidden.value.code is AiProviderErrorCode.FORBIDDEN

    await providers.configure_service(
        ADMIN,
        AiProviderEngine.OPENAI,
        model="gpt-4o",
        api_key="first-secret",
    )
    preserved = await providers.configure_service(
        ADMIN,
        AiProviderEngine.OPENAI,
        model="gpt-4.1",
        api_key=None,
    )
    assert preserved.model == "gpt-4.1"
    assert repository.items["openai"].credential_ciphertext == b"openai:first-secret"

    await providers.configure_service(
        ADMIN,
        AiProviderEngine.OPENAI,
        api_key="second-secret",
    )
    assert repository.items["openai"].credential_ciphertext == b"openai:second-secret"

    await providers.configure_service(
        ADMIN,
        AiProviderEngine.DEEPSEEK,
        api_key="ds-secret",
    )
    assert repository.items["deepseek"].is_active is True
    assert repository.items["openai"].is_active is False

    activated = await providers.activate_service(ADMIN, AiProviderEngine.OPENAI)
    assert activated.is_active is True
    assert repository.items["deepseek"].is_active is False

    # Clearing resets service cleanly even if active
    await providers.clear_service(ADMIN, AiProviderEngine.OPENAI)
    assert "openai" not in repository.items
    with pytest.raises(AiProviderError) as not_found:
        await providers.clear_service(ADMIN, AiProviderEngine.OPENAI)
    assert not_found.value.code is AiProviderErrorCode.NOT_FOUND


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
    await providers.configure_service(
        ADMIN,
        AiProviderEngine.OPENAI,
        model="gpt-4o",
        api_key="stored-secret-token",
    )

    result = await providers.test_connection(ADMIN, engine=AiProviderEngine.OPENAI)
    assert result.ok is True
    assert seen_auth == ["Bearer stored-secret-token", "Bearer stored-secret-token"]

    await providers.configure_service(
        ADMIN,
        AiProviderEngine.VOLCENGINE,
        preset_id="volcengine-ark-v3",
        api_key="ark-payg-secret",
    )
    with pytest.raises(AiProviderError) as error:
        await providers.test_connection(
            ADMIN,
            engine=AiProviderEngine.VOLCENGINE,
            preset_id="volcengine-coding-v3",
        )
    assert error.value.code is AiProviderErrorCode.INVALID_PROFILE
