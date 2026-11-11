from __future__ import annotations

from datetime import datetime

from pydantic import Field, SecretStr, model_validator

from app.schemas.common import StrictModel
from app.services.ai_provider_models import (
    AiProviderAuthMode,
    AiProviderConnectionTestResult,
    AiProviderEngine,
    AiProviderProfile,
    ProbeStatus,
)
from app.services.ai_provider_presets import (
    OfficialProviderPreset,
    StructuredOutputMode,
    model_supports_vision,
    preset_for_profile,
    structured_output_mode_for_engine,
)


class AiProviderProfileResponse(StrictModel):
    key: str
    display_name: str
    engine: AiProviderEngine
    auth_mode: AiProviderAuthMode
    base_url: str | None
    model: str
    credential_configured: bool
    is_active: bool
    is_fallback: bool
    preset_id: str | None
    supports_vision: bool
    supports_models_endpoint: bool
    structured_output_mode: StructuredOutputMode
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_domain(cls, value: AiProviderProfile) -> AiProviderProfileResponse:
        preset = preset_for_profile(value.engine, value.base_url)
        return cls(
            key=value.key,
            display_name=value.display_name,
            engine=value.engine,
            auth_mode=value.auth_mode,
            base_url=value.base_url,
            model=value.model,
            credential_configured=value.credential_configured,
            is_active=value.is_active,
            is_fallback=value.is_fallback,
            preset_id=preset.id if preset else None,
            supports_vision=model_supports_vision(
                value.engine, value.model, base_url=value.base_url
            ),
            supports_models_endpoint=(
                preset.supports_models_endpoint if preset else False
            ),
            structured_output_mode=structured_output_mode_for_engine(value.engine),
            created_at=value.created_at,
            updated_at=value.updated_at,
        )


class AiProviderProfileListResponse(StrictModel):
    items: tuple[AiProviderProfileResponse, ...]
    agent_available: bool


class AiProviderSuggestedModelResponse(StrictModel):
    id: str
    label: str
    supports_vision: bool
    notes: str = ""


class AiProviderPresetResponse(StrictModel):
    id: str
    engine: AiProviderEngine
    display_name: str
    base_url: str
    auth_mode: AiProviderAuthMode
    default_model: str
    suggested_models: tuple[AiProviderSuggestedModelResponse, ...]
    supports_vision: bool
    supports_models_endpoint: bool
    structured_output_mode: StructuredOutputMode
    endpoint_kind: str
    supports_custom_model_id: bool
    key_isolation_notice: str

    @classmethod
    def from_domain(cls, value: OfficialProviderPreset) -> AiProviderPresetResponse:
        return cls(
            id=value.id,
            engine=value.engine,
            display_name=value.display_name,
            base_url=value.base_url,
            auth_mode=value.auth_mode,
            default_model=value.default_model,
            suggested_models=tuple(
                AiProviderSuggestedModelResponse(
                    id=item.id,
                    label=item.label,
                    supports_vision=item.supports_vision,
                    notes=item.notes,
                )
                for item in value.suggested_models
            ),
            supports_vision=value.supports_vision,
            supports_models_endpoint=value.supports_models_endpoint,
            structured_output_mode=value.structured_output_mode,
            endpoint_kind=value.endpoint_kind,
            supports_custom_model_id=value.supports_custom_model_id,
            key_isolation_notice=value.key_isolation_notice,
        )


class AiProviderPresetListResponse(StrictModel):
    items: tuple[AiProviderPresetResponse, ...]


class CreateAiProviderProfileRequest(StrictModel):
    key: str = Field(min_length=1, max_length=32, pattern=r"^[a-z][a-z0-9_-]*$")
    display_name: str = Field(min_length=1, max_length=64)
    engine: AiProviderEngine
    auth_mode: AiProviderAuthMode
    base_url: str | None = Field(default=None, max_length=2048)
    model: str = Field(min_length=1, max_length=128)
    api_key: SecretStr | None = Field(default=None, max_length=4096)

    def service_values(self) -> dict[str, object]:
        return {
            **self.model_dump(exclude={"api_key"}),
            "api_key": self.api_key.get_secret_value() if self.api_key else None,
        }


class UpdateAiProviderProfileRequest(StrictModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=64)
    engine: AiProviderEngine | None = None
    auth_mode: AiProviderAuthMode | None = None
    base_url: str | None = Field(default=None, max_length=2048)
    model: str | None = Field(default=None, min_length=1, max_length=128)
    api_key: SecretStr | None = Field(default=None, max_length=4096)

    @model_validator(mode="after")
    def require_change(self) -> UpdateAiProviderProfileRequest:
        if not self.model_fields_set:
            raise ValueError("at least one change is required")
        return self

    def service_values(self) -> dict[str, object]:
        return {
            "display_name": self.display_name,
            "engine": self.engine,
            "auth_mode": self.auth_mode,
            "base_url": self.base_url,
            "base_url_changed": "base_url" in self.model_fields_set,
            "model": self.model,
            "api_key": self.api_key.get_secret_value() if self.api_key else None,
        }


class TestAiProviderConnectionRequest(StrictModel):
    provider_key: str | None = Field(
        default=None, min_length=1, max_length=32, pattern=r"^[a-z][a-z0-9_-]*$"
    )
    engine: AiProviderEngine | None = None
    auth_mode: AiProviderAuthMode | None = None
    base_url: str | None = Field(default=None, max_length=2048)
    model: str | None = Field(default=None, min_length=1, max_length=128)
    api_key: SecretStr | None = Field(default=None, max_length=4096)

    @model_validator(mode="after")
    def require_target_or_draft(self) -> TestAiProviderConnectionRequest:
        if self.provider_key is None and (
            self.engine is None
            or self.base_url is None
            or self.model is None
            or self.api_key is None
        ):
            raise ValueError(
                "provider_key or complete draft "
                "(engine, base_url, model, api_key) is required"
            )
        return self


class AiProviderConnectionTestResponse(StrictModel):
    ok: bool
    status: ProbeStatus
    http_status: int | None
    preset_id: str | None
    supports_vision: bool
    structured_output_mode: StructuredOutputMode
    models_endpoint_supported: bool
    chat_endpoint_reachable: bool
    discovered_models: tuple[str, ...]
    latency_ms: int | None
    vision_notice: str
    capability_notice: str
    message: str

    @classmethod
    def from_domain(
        cls, value: AiProviderConnectionTestResult
    ) -> AiProviderConnectionTestResponse:
        return cls(
            ok=value.ok,
            status=value.status,
            http_status=value.http_status,
            preset_id=value.preset_id,
            supports_vision=value.supports_vision,
            structured_output_mode=value.structured_output_mode,
            models_endpoint_supported=value.models_endpoint_supported,
            chat_endpoint_reachable=value.chat_endpoint_reachable,
            discovered_models=value.discovered_models,
            latency_ms=value.latency_ms,
            vision_notice=value.vision_notice,
            capability_notice=value.capability_notice,
            message=value.message,
        )
