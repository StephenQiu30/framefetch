from __future__ import annotations

from datetime import datetime

from pydantic import Field, SecretStr

from app.schemas.common import StrictModel
from app.services.ai_provider_models import (
    AiProviderConnectionTestResult,
    AiProviderEngine,
    ProbeStatus,
)
from app.services.ai_provider_presets import (
    OfficialProviderPreset,
    StructuredOutputMode,
)
from app.services.ai_providers import AiProviderServiceView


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


class AiProviderProfileResponse(StrictModel):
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
    presets: tuple[AiProviderPresetResponse, ...]
    updated_at: datetime | None

    @classmethod
    def from_domain(cls, value: AiProviderServiceView) -> AiProviderProfileResponse:
        return cls(
            engine=value.engine,
            display_name=value.display_name,
            credential_configured=value.credential_configured,
            is_active=value.is_active,
            preset_id=value.preset_id,
            base_url=value.base_url,
            model=value.model,
            supports_vision=value.supports_vision,
            supports_models_endpoint=value.supports_models_endpoint,
            structured_output_mode=value.structured_output_mode,
            presets=tuple(
                AiProviderPresetResponse.from_domain(item) for item in value.presets
            ),
            updated_at=value.updated_at,
        )


class AiProviderProfileListResponse(StrictModel):
    items: tuple[AiProviderProfileResponse, ...]
    agent_available: bool


class ConfigureAiProviderRequest(StrictModel):
    preset_id: str | None = Field(default=None, min_length=1, max_length=64)
    model: str | None = Field(default=None, min_length=1, max_length=128)
    api_key: SecretStr | None = Field(default=None, max_length=4096)
    activate: bool = True

    def service_values(self) -> dict[str, object]:
        return {
            "preset_id": self.preset_id,
            "model": self.model,
            "api_key": self.api_key.get_secret_value() if self.api_key else None,
            "activate": self.activate,
        }


class TestAiProviderConnectionRequest(StrictModel):
    engine: AiProviderEngine
    preset_id: str | None = Field(default=None, min_length=1, max_length=64)
    model: str | None = Field(default=None, min_length=1, max_length=128)
    api_key: SecretStr | None = Field(default=None, max_length=4096)

    def service_values(self) -> dict[str, object]:
        return {
            "engine": self.engine,
            "preset_id": self.preset_id,
            "model": self.model,
            "api_key": self.api_key.get_secret_value() if self.api_key else None,
        }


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
