"""Official AI provider preset catalog, URL normalization, and capability rules."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal
from urllib.parse import urlsplit, urlunsplit

from app.services.ai_provider_models import (
    AiProviderAuthMode,
    AiProviderEngine,
    AiProviderError,
    AiProviderErrorCode,
)

StructuredOutputMode = Literal["json_schema", "json_object"]

SERVICE_DISPLAY_NAMES: dict[AiProviderEngine, str] = {
    AiProviderEngine.VOLCENGINE: "火山引擎方舟",
    AiProviderEngine.DEEPSEEK: "DeepSeek",
    AiProviderEngine.OPENAI: "OpenAI",
}

_ARK_HOST = re.compile(r"^ark\.[a-z0-9-]+\.volces\.com$")
_ARK_ALLOWED_PATHS = ("/api/v3", "/api/coding/v3", "/api/plan/v3")


@dataclass(frozen=True, slots=True)
class OfficialModelDescriptor:
    """Suggested official model with explicit vision capability metadata."""

    id: str
    label: str
    supports_vision: bool
    notes: str = ""


@dataclass(frozen=True, slots=True)
class OfficialProviderPreset:
    """Metadata for an officially supported API provider endpoint."""

    id: str
    engine: AiProviderEngine
    display_name: str
    base_url: str
    auth_mode: AiProviderAuthMode
    default_model: str
    suggested_models: tuple[OfficialModelDescriptor, ...]
    supports_vision: bool
    supports_models_endpoint: bool
    structured_output_mode: StructuredOutputMode
    endpoint_kind: str
    supports_custom_model_id: bool
    key_isolation_notice: str = ""


OFFICIAL_PROVIDER_PRESETS: tuple[OfficialProviderPreset, ...] = (
    OfficialProviderPreset(
        id="volcengine-ark-v3",
        engine=AiProviderEngine.VOLCENGINE,
        display_name="按量付费 V3",
        base_url="https://ark.cn-beijing.volces.com/api/v3",
        auth_mode=AiProviderAuthMode.API_KEY,
        default_model="doubao-seed-2-0-lite",
        suggested_models=(
            OfficialModelDescriptor(
                id="doubao-seed-2-0-lite",
                label="Doubao Seed 2.0 Lite（多模态）",
                supports_vision=True,
            ),
            OfficialModelDescriptor(
                id="doubao-seed-2-0-pro",
                label="Doubao Seed 2.0 Pro（多模态）",
                supports_vision=True,
            ),
            OfficialModelDescriptor(
                id="doubao-seed-1-6-vision-250815",
                label="Doubao Seed 1.6 Vision（多模态）",
                supports_vision=True,
            ),
            OfficialModelDescriptor(
                id="deepseek-v3-250324",
                label="DeepSeek V3（方舟纯文本）",
                supports_vision=False,
            ),
        ),
        supports_vision=True,
        supports_models_endpoint=True,
        structured_output_mode="json_schema",
        endpoint_kind="payg",
        supports_custom_model_id=True,
        key_isolation_notice=(
            "仅使用方舟按量 API Key，禁止与 Coding Plan / Agent Plan 套餐密钥混用；"
            "支持官方 Model ID 或接入点 ID（ep-...）。"
        ),
    ),
    OfficialProviderPreset(
        id="volcengine-coding-v3",
        engine=AiProviderEngine.VOLCENGINE,
        display_name="Coding Plan V3",
        base_url="https://ark.cn-beijing.volces.com/api/coding/v3",
        auth_mode=AiProviderAuthMode.API_KEY,
        default_model="ark-code-latest",
        suggested_models=(
            OfficialModelDescriptor(
                id="ark-code-latest",
                label="Ark Code Latest（编码套餐）",
                supports_vision=False,
                notes="Coding Plan 套餐默认聚合模型",
            ),
            OfficialModelDescriptor(
                id="doubao-seed-code",
                label="Doubao Seed Code（纯文本）",
                supports_vision=False,
            ),
        ),
        supports_vision=False,
        supports_models_endpoint=False,
        structured_output_mode="json_schema",
        endpoint_kind="coding_plan",
        supports_custom_model_id=True,
        key_isolation_notice=(
            "仅使用方舟 Coding Plan 专属 API Key，不可与按量 V3 或 Agent Plan 混用；"
            "该套餐端点不支持 GET /models。"
        ),
    ),
    OfficialProviderPreset(
        id="volcengine-agent-v3",
        engine=AiProviderEngine.VOLCENGINE,
        display_name="Agent Plan V3",
        base_url="https://ark.cn-beijing.volces.com/api/plan/v3",
        auth_mode=AiProviderAuthMode.API_KEY,
        default_model="doubao-seed-2-0-lite",
        suggested_models=(
            OfficialModelDescriptor(
                id="doubao-seed-2-0-lite",
                label="Doubao Seed 2.0 Lite（多模态）",
                supports_vision=True,
            ),
            OfficialModelDescriptor(
                id="doubao-seed-2-0-pro",
                label="Doubao Seed 2.0 Pro（多模态）",
                supports_vision=True,
            ),
        ),
        supports_vision=True,
        supports_models_endpoint=False,
        structured_output_mode="json_schema",
        endpoint_kind="agent_plan",
        supports_custom_model_id=True,
        key_isolation_notice=(
            "仅使用方舟 Agent Plan 专属 API Key，不可与按量 V3 或 Coding Plan 混用；"
            "该套餐端点不支持 GET /models。"
        ),
    ),
    OfficialProviderPreset(
        id="deepseek-official",
        engine=AiProviderEngine.DEEPSEEK,
        display_name="官方直连",
        base_url="https://api.deepseek.com",
        auth_mode=AiProviderAuthMode.API_KEY,
        default_model="deepseek-chat",
        suggested_models=(
            OfficialModelDescriptor(
                id="deepseek-chat",
                label="DeepSeek Chat（纯文本）",
                supports_vision=False,
            ),
            OfficialModelDescriptor(
                id="deepseek-reasoner",
                label="DeepSeek Reasoner（纯文本推理）",
                supports_vision=False,
            ),
            OfficialModelDescriptor(
                id="deepseek-v4-flash-vision-exp",
                label="DeepSeek V4 Flash Vision（多模态）",
                supports_vision=True,
            ),
        ),
        supports_vision=True,
        supports_models_endpoint=True,
        structured_output_mode="json_object",
        endpoint_kind="official",
        supports_custom_model_id=True,
        key_isolation_notice=(
            "官方直连 https://api.deepseek.com；纯文本模型可用于剧本与文档类 Skill，"
            "视频视觉分析需选择多模态视觉模型。"
        ),
    ),
    OfficialProviderPreset(
        id="openai-official",
        engine=AiProviderEngine.OPENAI,
        display_name="官方直连",
        base_url="https://api.openai.com/v1",
        auth_mode=AiProviderAuthMode.API_KEY,
        default_model="gpt-4.1-mini",
        suggested_models=(
            OfficialModelDescriptor(
                id="gpt-4.1-mini",
                label="GPT-4.1 Mini（多模态）",
                supports_vision=True,
            ),
            OfficialModelDescriptor(
                id="gpt-4.1",
                label="GPT-4.1（多模态）",
                supports_vision=True,
            ),
            OfficialModelDescriptor(
                id="gpt-4o",
                label="GPT-4o（多模态）",
                supports_vision=True,
            ),
            OfficialModelDescriptor(
                id="gpt-4o-mini",
                label="GPT-4o Mini（多模态）",
                supports_vision=True,
            ),
            OfficialModelDescriptor(
                id="o3-mini",
                label="o3-mini（纯文本推理）",
                supports_vision=False,
            ),
        ),
        supports_vision=True,
        supports_models_endpoint=True,
        structured_output_mode="json_schema",
        endpoint_kind="official",
        supports_custom_model_id=True,
        key_isolation_notice=(
            "官方直连 https://api.openai.com/v1，"
            "原生支持 json_schema strict 与多模态工具调用。"
        ),
    ),
)

_PRESETS_BY_ID: dict[str, OfficialProviderPreset] = {
    preset.id: preset for preset in OFFICIAL_PROVIDER_PRESETS
}

_PRESETS_BY_ENGINE: dict[AiProviderEngine, tuple[OfficialProviderPreset, ...]] = {
    engine: tuple(p for p in OFFICIAL_PROVIDER_PRESETS if p.engine is engine)
    for engine in AiProviderEngine
}

_PRESETS_BY_ENGINE_AND_PATH: dict[
    tuple[AiProviderEngine, str], OfficialProviderPreset
] = {
    (preset.engine, urlsplit(preset.base_url).path): preset
    for preset in OFFICIAL_PROVIDER_PRESETS
}

_MODELS_BY_ENGINE_ID: dict[tuple[AiProviderEngine, str], bool] = {
    (preset.engine, descriptor.id.casefold()): descriptor.supports_vision
    for preset in OFFICIAL_PROVIDER_PRESETS
    for descriptor in preset.suggested_models
}

_OPENAI_TEXT_ONLY_PREFIXES = (
    "o1-mini",
    "o3-mini",
    "gpt-3.5",
    "gpt-4-turbo-preview",
    "gpt-4-0314",
    "gpt-4-0613",
    "gpt-4-32k",
)
_OPENAI_VISION_TOKENS = (
    "gpt-4o",
    "gpt-4.1",
    "gpt-4.5",
    "gpt-5",
    "gpt-4-turbo",
    "o1",
    "o3",
    "o4",
    "vision",
)
_VOLCENGINE_VISION_TOKENS = ("vision", "-vl", "vl-", "seed-1-6", "seed-1-8", "seed-2")
_VOLCENGINE_TEXT_ONLY_TOKENS = (
    "deepseek-",
    "code",
    "doubao-1-5-pro",
    "doubao-1-5-lite",
    "doubao-pro",
    "doubao-lite",
)


def normalize_official_base_url(engine: AiProviderEngine, value: str | None) -> str:
    """Validate and canonicalize an endpoint URL for an official engine."""
    if value is None or not value.strip():
        raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)
    try:
        parsed = urlsplit(value.strip())
        port = parsed.port
    except ValueError as exc:
        raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE) from exc

    if (
        parsed.scheme.casefold() != "https"
        or parsed.hostname is None
        or parsed.username is not None
        or parsed.password is not None
        or parsed.query
        or parsed.fragment
    ):
        raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)

    host = parsed.hostname.casefold()
    netloc = f"{host}:{port}" if port is not None else host
    path = parsed.path.rstrip("/")

    if engine is AiProviderEngine.VOLCENGINE:
        if _ARK_HOST.fullmatch(host) is None or path not in _ARK_ALLOWED_PATHS:
            raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)
        return urlunsplit(("https", netloc, path, "", ""))

    if engine is AiProviderEngine.DEEPSEEK:
        if host != "api.deepseek.com" or path not in {"", "/v1"}:
            raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)
        return urlunsplit(("https", netloc, "", "", ""))

    if engine is AiProviderEngine.OPENAI:
        if host != "api.openai.com" or path not in {"", "/v1"}:
            raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)
        return urlunsplit(("https", netloc, "/v1", "", ""))

    raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)


def service_display_name(engine: AiProviderEngine) -> str:
    return SERVICE_DISPLAY_NAMES[engine]


def presets_for_engine(engine: AiProviderEngine) -> tuple[OfficialProviderPreset, ...]:
    return _PRESETS_BY_ENGINE[engine]


def default_preset_for_engine(engine: AiProviderEngine) -> OfficialProviderPreset:
    return _PRESETS_BY_ENGINE[engine][0]


def preset_by_id(preset_id: str) -> OfficialProviderPreset | None:
    return _PRESETS_BY_ID.get(preset_id.strip())


def resolve_preset(
    engine: AiProviderEngine,
    *,
    preset_id: str | None = None,
    base_url: str | None = None,
) -> OfficialProviderPreset:
    if preset_id is not None:
        preset = preset_by_id(preset_id)
        if preset is None or preset.engine is not engine:
            raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)
        return preset
    if base_url is not None:
        matched = preset_for_profile(engine, base_url)
        if matched is None:
            raise AiProviderError(AiProviderErrorCode.INVALID_PROFILE)
        return matched
    return default_preset_for_engine(engine)


def preset_for_profile(
    engine: AiProviderEngine, base_url: str | None
) -> OfficialProviderPreset | None:
    """Resolve the matching official preset metadata for a stored profile."""
    try:
        canonical = normalize_official_base_url(engine, base_url)
    except AiProviderError:
        return None
    return _PRESETS_BY_ENGINE_AND_PATH.get((engine, urlsplit(canonical).path))


def structured_output_mode_for_engine(engine: AiProviderEngine) -> StructuredOutputMode:
    return "json_object" if engine is AiProviderEngine.DEEPSEEK else "json_schema"


def model_supports_vision(
    engine: AiProviderEngine,
    model: str,
    *,
    base_url: str | None = None,
) -> bool:
    """Return whether an official engine and model pair supports vision input."""
    normalized = model.strip().casefold()
    if not normalized:
        return False
    known = _MODELS_BY_ENGINE_ID.get((engine, normalized))
    if known is not None:
        return known

    if engine is AiProviderEngine.DEEPSEEK:
        return any(token in normalized for token in ("vision", "-vl", "vl-", "omni"))

    if engine is AiProviderEngine.VOLCENGINE:
        if base_url is not None:
            preset = preset_for_profile(engine, base_url)
            if (
                preset is not None
                and preset.endpoint_kind == "coding_plan"
                and not any(
                    token in normalized for token in (*_VOLCENGINE_VISION_TOKENS, "ep-")
                )
            ):
                return False
        if any(token in normalized for token in _VOLCENGINE_VISION_TOKENS):
            return True
        if normalized.startswith("ep-"):
            return True
        if any(token in normalized for token in _VOLCENGINE_TEXT_ONLY_TOKENS):
            return False
        return False

    if engine is AiProviderEngine.OPENAI:
        if normalized.startswith(_OPENAI_TEXT_ONLY_PREFIXES):
            return False
        return any(token in normalized for token in _OPENAI_VISION_TOKENS)

    return False
