"""Domain models, errors, and repository ports for AI analysis providers."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from typing import Literal, Protocol

ProbeStatus = Literal[
    "ok",
    "models_unsupported_chat_ok",
    "auth_failed",
    "model_rejected",
    "rate_limited",
    "upstream_error",
    "timeout",
    "network_error",
]


class AiProviderEngine(StrEnum):
    VOLCENGINE = "volcengine"
    DEEPSEEK = "deepseek"
    OPENAI = "openai"


class AiProviderAuthMode(StrEnum):
    API_KEY = "api_key"


@dataclass(frozen=True, slots=True)
class AiProviderProfile:
    key: str
    display_name: str
    engine: AiProviderEngine
    auth_mode: AiProviderAuthMode
    base_url: str | None
    model: str
    credential_ciphertext: bytes | None
    credential_key_id: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime
    is_fallback: bool = False

    @property
    def credential_configured(self) -> bool:
        return (
            self.credential_ciphertext is not None
            and self.credential_key_id is not None
        )


@dataclass(frozen=True, slots=True)
class AiProviderConnectionTestResult:
    ok: bool
    status: ProbeStatus
    http_status: int | None
    preset_id: str | None
    supports_vision: bool
    structured_output_mode: Literal["json_schema", "json_object"]
    models_endpoint_supported: bool
    chat_endpoint_reachable: bool
    discovered_models: tuple[str, ...]
    latency_ms: int | None
    vision_notice: str
    capability_notice: str
    message: str


class AiProviderErrorCode(StrEnum):
    FORBIDDEN = "forbidden"
    INVALID_PROFILE = "invalid_ai_provider_profile"
    CONFLICT = "ai_provider_conflict"
    NOT_FOUND = "ai_provider_not_found"
    ACTIVE_DELETE = "active_ai_provider_delete"


class AiProviderError(RuntimeError):
    def __init__(self, code: AiProviderErrorCode) -> None:
        self.code = code
        super().__init__(code.value)


class DuplicateAiProviderKeyError(RuntimeError):
    pass


class AiProviderSecretCipher(Protocol):
    @property
    def key_id(self) -> str: ...

    def encrypt(self, provider_key: str, secret: str) -> bytes: ...

    def decrypt(self, provider_key: str, ciphertext: bytes, key_id: str) -> str: ...


class AnalysisAgentAvailability(Protocol):
    async def is_available(self, now: datetime) -> bool: ...


class AiProviderProbe(Protocol):
    async def probe(
        self,
        *,
        engine: AiProviderEngine,
        base_url: str,
        model: str,
        api_key: str,
    ) -> AiProviderConnectionTestResult: ...


class AiProviderRepository(Protocol):
    async def list_profiles(self) -> tuple[AiProviderProfile, ...]: ...

    async def get_profile(self, key: str) -> AiProviderProfile | None: ...

    async def get_active_profile(self) -> AiProviderProfile | None: ...

    async def get_fallback_profile(self) -> AiProviderProfile | None: ...

    async def create_profile(
        self,
        *,
        key: str,
        display_name: str,
        engine: AiProviderEngine,
        auth_mode: AiProviderAuthMode,
        base_url: str | None,
        model: str,
        credential_ciphertext: bytes | None,
        credential_key_id: str | None,
        now: datetime,
    ) -> AiProviderProfile: ...

    async def update_profile(
        self,
        key: str,
        *,
        display_name: str | None,
        engine: AiProviderEngine | None,
        auth_mode: AiProviderAuthMode | None,
        base_url: str | None,
        base_url_changed: bool,
        model: str | None,
        credential_ciphertext: bytes | None,
        credential_key_id: str | None,
        credential_changed: bool,
        now: datetime,
    ) -> AiProviderProfile | None: ...

    async def activate_profile(
        self, key: str, *, now: datetime
    ) -> AiProviderProfile | None: ...

    async def set_fallback_profile(
        self, key: str, *, now: datetime
    ) -> AiProviderProfile | None: ...

    async def clear_fallback_profile(
        self, key: str, *, now: datetime
    ) -> AiProviderProfile | None: ...

    async def delete_profile(self, key: str) -> bool: ...
