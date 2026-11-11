"""Validation helpers for official AI provider configuration."""

from __future__ import annotations

from app.services.ai_provider_models import (
    AiProviderError,
    AiProviderErrorCode,
)
from app.services.auth.models import CurrentUser, UserRole


def require_admin(actor: CurrentUser) -> None:
    if actor.role is not UserRole.ADMIN:
        raise AiProviderError(AiProviderErrorCode.FORBIDDEN)


def validated_model(value: str) -> str:
    normalized = value.strip()
    if not 1 <= len(normalized) <= 128 or any(ord(char) < 32 for char in normalized):
        raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)
    return normalized


def validated_api_key(value: str | None) -> str:
    if value is None or not value.strip():
        raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)
    cleaned = value.strip()
    if len(cleaned) > 4096:
        raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)
    return cleaned
