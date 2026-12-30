"""Translate the Pi agent's bounded probe receipt to the administration view."""

from __future__ import annotations

import time

import httpx

from app.integrations.ai_api.errors import AnalysisCliError
from app.integrations.ai_api.http import profile_reference, request_json
from app.services.ai_provider_models import (
    AiProviderConnectionTestResult,
    AiProviderEngine,
    ProbeStatus,
)
from app.services.ai_provider_presets import (
    model_supports_vision,
    normalize_official_base_url,
    preset_for_profile,
    structured_output_mode_for_engine,
)

_PROBE_TIMEOUT_SECONDS = 10.0
_MAX_PROBE_BYTES = 2 * 1024 * 1024
_MAX_DISCOVERED_MODELS = 200


def _vision_notice(supports_vision: bool) -> str:
    if supports_vision:
        return "当前模型支持多模态图像输入，可执行视频与文档全量 Skill。"
    return (
        "当前模型为纯文本模型，仅支持剧本分析与文档排版 Skill，"
        "视频 Skill 将在执行前被门禁拦截。"
    )


def _capability_notice(
    *,
    models_supported: bool,
    chat_reachable: bool,
    preset_id: str | None,
) -> str:
    if preset_id in {"volcengine-coding-v3", "volcengine-agent-v3"}:
        return "套餐专属端点不支持 GET /models；请确保仅使用对应套餐专属 API Key，" + (
            "推理端点可达。" if chat_reachable else "推理端点探测未通过。"
        )
    if models_supported and chat_reachable:
        return "官方模型列表（GET /models）与推理端点（POST /chat/completions）均可达。"
    if not models_supported and chat_reachable:
        return (
            "当前端点未开放 GET /models，但官方推理端点（POST /chat/completions）可达。"
        )
    if models_supported:
        return "GET /models 可达，但当前指定模型推理探测未通过。"
    return "未能确认推理端点可用状态，请核对端点、Key 与模型标识。"


class AgentProviderProbe:
    """Request a single connectivity check from the private agent."""

    def __init__(
        self,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
        timeout_seconds: float = _PROBE_TIMEOUT_SECONDS,
    ) -> None:
        self._transport = transport
        self._timeout_seconds = timeout_seconds

    async def probe(
        self,
        *,
        engine: AiProviderEngine,
        base_url: str,
        model: str,
        api_key: str,
    ) -> AiProviderConnectionTestResult:
        canonical_url = normalize_official_base_url(engine, base_url)
        preset = preset_for_profile(engine, canonical_url)
        supports_vision = model_supports_vision(engine, model, base_url=canonical_url)
        structured_mode = structured_output_mode_for_engine(engine)
        models_supported = bool(preset.supports_models_endpoint) if preset else False
        discovered_models: tuple[str, ...] = ()
        started = time.monotonic()

        def build(
            *,
            ok: bool,
            status: ProbeStatus,
            http_status: int | None,
            chat_reachable: bool,
            models_ok: bool,
            message: str,
        ) -> AiProviderConnectionTestResult:
            latency_ms = max(1, int((time.monotonic() - started) * 1000))
            return AiProviderConnectionTestResult(
                ok=ok,
                status=status,
                http_status=http_status,
                preset_id=preset.id if preset else None,
                supports_vision=supports_vision,
                structured_output_mode=structured_mode,
                models_endpoint_supported=models_ok,
                chat_endpoint_reachable=chat_reachable,
                discovered_models=discovered_models,
                latency_ms=latency_ms,
                vision_notice=_vision_notice(supports_vision),
                capability_notice=_capability_notice(
                    models_supported=models_ok,
                    chat_reachable=chat_reachable,
                    preset_id=preset.id if preset else None,
                ),
                message=message,
            )

        try:
            receipt = await request_json(
                "probe",
                api_key=api_key,
                body=profile_reference(engine, canonical_url, model),
                timeout_seconds=self._timeout_seconds,
                maximum_bytes=_MAX_PROBE_BYTES,
                transport=self._transport,
            )
            code = receipt.get("code")
            catalog = receipt.get("catalog")
            models = receipt.get("models")
            if (
                type(code) is not int
                or not 100 <= code <= 599
                or not isinstance(catalog, bool)
                or not isinstance(models, list)
                or len(models) > _MAX_DISCOVERED_MODELS
                or not all(
                    isinstance(m, str) and 0 < len(m) <= 128 and api_key not in m
                    for m in models
                )
            ):
                raise AnalysisCliError("invalid_model_output")
            chat_code = code
            models_supported = catalog
            discovered_models = tuple(models)
        except AnalysisCliError as error:
            if error.code == "analysis_cli_timeout":
                return build(
                    ok=False,
                    status="timeout",
                    http_status=None,
                    chat_reachable=False,
                    models_ok=models_supported,
                    message="连接官方端点超时，请检查出网网络或稍后重试。",
                )
            return build(
                ok=False,
                status="network_error",
                http_status=None,
                chat_reachable=False,
                models_ok=models_supported,
                message="网络请求失败，无法连接官方推理端点。",
            )

        if chat_code == 200:
            if models_supported:
                return build(
                    ok=True,
                    status="ok",
                    http_status=200,
                    chat_reachable=True,
                    models_ok=True,
                    message="官方连接与推理探测成功。",
                )
            return build(
                ok=True,
                status="models_unsupported_chat_ok",
                http_status=200,
                chat_reachable=True,
                models_ok=False,
                message="当前端点不支持 /models，但推理端点探测成功。",
            )
        if chat_code in {401, 403}:
            return build(
                ok=False,
                status="auth_failed",
                http_status=chat_code,
                chat_reachable=False,
                models_ok=models_supported,
                message=(
                    "鉴权失败（401/403）：请检查 API Key 是否有效，"
                    "以及是否与当前官方端点套餐类型严格匹配。"
                ),
            )
        if chat_code in {402, 429}:
            return build(
                ok=False,
                status="rate_limited",
                http_status=chat_code,
                chat_reachable=True,
                models_ok=models_supported,
                message="端点可达但账号触发限流或额度不足（402/429）。",
            )
        if chat_code in {400, 404, 422}:
            return build(
                ok=False,
                status="model_rejected",
                http_status=chat_code,
                chat_reachable=True,
                models_ok=models_supported,
                message=(
                    f"推理端点拒绝当前模型或请求参数（HTTP {chat_code}），"
                    "请核对模型 ID。"
                ),
            )
        return build(
            ok=False,
            status="upstream_error",
            http_status=chat_code,
            chat_reachable=False,
            models_ok=models_supported,
            message=f"官方服务返回异常状态（HTTP {chat_code}）。",
        )
