"""Service for managing the three built-in official AI provider channels."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime

from app.services.ai_provider_models import (
    OFFICIAL_ENGINE_ORDER,
    AiProviderAuthMode,
    AiProviderConnectionTestResult,
    AiProviderEngine,
    AiProviderError,
    AiProviderErrorCode,
    AiProviderProbe,
    AiProviderProfile,
    AiProviderRepository,
    AiProviderSecretCipher,
    AnalysisAgentAvailability,
)
from app.services.ai_provider_presets import (
    OfficialProviderPreset,
    StructuredOutputMode,
    default_preset_for_engine,
    model_supports_vision,
    preset_for_profile,
    presets_for_engine,
    resolve_preset,
    service_display_name,
    structured_output_mode_for_engine,
)
from app.services.ai_provider_validation import (
    require_admin as _require_admin,
)
from app.services.ai_provider_validation import (
    validated_api_key as _validated_api_key,
)
from app.services.ai_provider_validation import (
    validated_model as _validated_model,
)
from app.services.auth.models import CurrentUser

__all__ = [
    "AiProviderAuthMode",
    "AiProviderConnectionTestResult",
    "AiProviderEngine",
    "AiProviderError",
    "AiProviderErrorCode",
    "AiProviderProbe",
    "AiProviderProfile",
    "AiProviderRepository",
    "AiProviderSecretCipher",
    "AiProviderService",
    "AiProviderServiceView",
    "AnalysisAgentAvailability",
]


@dataclass(frozen=True, slots=True)
class AiProviderServiceView:
    """Merged configuration and built-in preset metadata for one official service."""

    engine: AiProviderEngine
    display_name: str
    credential_configured: bool
    is_active: bool
    preset_id: str
    base_url: str
    model: str
    supports_vision: bool
    supports_models_endpoint: bool
    structured_output_mode: StructuredOutputMode
    presets: tuple[OfficialProviderPreset, ...]
    updated_at: datetime | None


def _utc_now() -> datetime:
    return datetime.now(UTC)


class AiProviderService:
    def __init__(
        self,
        repository: AiProviderRepository,
        cipher: AiProviderSecretCipher | None,
        *,
        now: Callable[[], datetime] = _utc_now,
        availability: AnalysisAgentAvailability | None = None,
        probe: AiProviderProbe | None = None,
    ) -> None:
        self._repository = repository
        self._cipher = cipher
        self._now = now
        self._availability = availability
        self._probe = probe

    async def list_services(
        self, actor: CurrentUser
    ) -> tuple[AiProviderServiceView, ...]:
        _require_admin(actor)
        profiles = await self._repository.list_profiles()
        by_key = {item.key: item for item in profiles}
        return tuple(
            _to_service_view(engine, by_key.get(engine.value))
            for engine in OFFICIAL_ENGINE_ORDER
        )

    async def agent_available(self, actor: CurrentUser) -> bool:
        _require_admin(actor)
        if self._availability is None or self._cipher is None:
            return False
        return await self._availability.is_available(self._now())

    async def configure_service(
        self,
        actor: CurrentUser,
        engine: AiProviderEngine,
        *,
        preset_id: str | None = None,
        model: str | None = None,
        api_key: str | None = None,
        activate: bool = True,
    ) -> AiProviderServiceView:
        _require_admin(actor)
        if self._cipher is None:
            raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)
        current = await self._repository.get_profile(engine.value)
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

        if model is not None:
            effective_model = _validated_model(model)
        elif current is not None and current_preset == preset:
            effective_model = current.model
        else:
            effective_model = preset.default_model

        endpoint_changed = current is not None and preset.base_url != current.base_url
        if api_key is not None and api_key.strip():
            secret = _validated_api_key(api_key)
            ciphertext = self._cipher.encrypt(engine.value, secret)
            key_id = self._cipher.key_id
        else:
            if (
                current is None
                or current.credential_ciphertext is None
                or current.credential_key_id is None
                or current.credential_key_id != self._cipher.key_id
                or endpoint_changed
            ):
                raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)
            ciphertext = current.credential_ciphertext
            key_id = current.credential_key_id

        saved = await self._repository.upsert_profile(
            key=engine.value,
            display_name=service_display_name(engine),
            engine=engine,
            auth_mode=AiProviderAuthMode.API_KEY,
            base_url=preset.base_url,
            model=effective_model,
            credential_ciphertext=ciphertext,
            credential_key_id=key_id,
            activate=activate,
            now=self._now(),
        )
        return _to_service_view(engine, saved)

    async def activate_service(
        self, actor: CurrentUser, engine: AiProviderEngine
    ) -> AiProviderServiceView:
        _require_admin(actor)
        updated = await self._repository.activate_profile(engine.value, now=self._now())
        if updated is None:
            raise AiProviderError(AiProviderErrorCode.NOT_FOUND)
        return _to_service_view(engine, updated)

    async def clear_service(self, actor: CurrentUser, engine: AiProviderEngine) -> None:
        _require_admin(actor)
        if not await self._repository.delete_profile(engine.value):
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
        _require_admin(actor)
        if self._cipher is None:
            raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)
        if self._probe is None:
            raise RuntimeError("AI provider connection probe is not configured")

        current = await self._repository.get_profile(engine.value)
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

        if model is not None:
            effective_model = _validated_model(model)
        elif current is not None and current_preset == preset:
            effective_model = current.model
        else:
            effective_model = preset.default_model

        if api_key is not None and api_key.strip():
            secret = _validated_api_key(api_key)
        else:
            if (
                current is None
                or current.base_url != preset.base_url
                or current.credential_ciphertext is None
                or current.credential_key_id is None
            ):
                raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)
            try:
                secret = self._cipher.decrypt(
                    current.key,
                    current.credential_ciphertext,
                    current.credential_key_id,
                )
            except ValueError as exc:
                raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE) from exc

        return await self._probe.probe(
            engine=engine,
            base_url=preset.base_url,
            model=effective_model,
            api_key=secret,
        )


def _to_service_view(
    engine: AiProviderEngine, saved: AiProviderProfile | None
) -> AiProviderServiceView:
    service_presets = presets_for_engine(engine)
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
                engine, default_preset.default_model, base_url=default_preset.base_url
            ),
            supports_models_endpoint=default_preset.supports_models_endpoint,
            structured_output_mode=structured_output_mode_for_engine(engine),
            presets=service_presets,
            updated_at=None,
        )

    matched_preset = preset_for_profile(engine, saved.base_url) or default_preset
    effective_base_url = saved.base_url or matched_preset.base_url
    return AiProviderServiceView(
        engine=engine,
        display_name=service_display_name(engine),
        credential_configured=saved.credential_configured,
        is_active=saved.is_active,
        preset_id=matched_preset.id,
        base_url=effective_base_url,
        model=saved.model,
        supports_vision=model_supports_vision(
            engine, saved.model, base_url=effective_base_url
        ),
        supports_models_endpoint=matched_preset.supports_models_endpoint,
        structured_output_mode=structured_output_mode_for_engine(engine),
        presets=service_presets,
        updated_at=saved.updated_at,
    )
