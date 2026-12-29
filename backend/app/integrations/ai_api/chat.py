"""Unified official OpenAI-compatible HTTP transport and structured output."""

from __future__ import annotations

import asyncio
import json
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

import httpx

from app.integrations.ai_api.errors import AnalysisCliError
from app.integrations.ai_api.http import request_json
from app.services.ai_provider_models import AiProviderEngine
from app.services.ai_provider_presets import (
    StructuredOutputMode,
    normalize_official_base_url,
    structured_output_mode_for_engine,
)


@dataclass(frozen=True, slots=True)
class ToolCallRequest:
    id: str
    name: str
    arguments_json: str


@dataclass(frozen=True, slots=True)
class ChatTurnResponse:
    content: str | None
    tool_calls: tuple[ToolCallRequest, ...]
    finish_reason: str | None
    raw_message: dict[str, Any]


def validate_json_against_schema(
    value: object,
    schema: dict[str, Any],
    *,
    root: dict[str, Any] | None = None,
    path: str = "$",
) -> str | None:
    """Validate parsed JSON output against an OpenAI-style JSON Schema subset."""
    root_schema = root if root is not None else schema
    ref = schema.get("$ref")
    if isinstance(ref, str):
        resolved = _resolve_ref(root_schema, ref)
        if resolved is not None:
            return validate_json_against_schema(
                value, resolved, root=root_schema, path=path
            )

    for union_key in ("anyOf", "oneOf"):
        variants = schema.get(union_key)
        if isinstance(variants, list) and variants:
            for variant in variants:
                if (
                    isinstance(variant, dict)
                    and validate_json_against_schema(
                        value, variant, root=root_schema, path=path
                    )
                    is None
                ):
                    return None
            return f"{path} does not satisfy {union_key}"

    if "const" in schema and value != schema["const"]:
        return f"{path} expected constant {schema['const']!r}"

    enum_values = schema.get("enum")
    if isinstance(enum_values, list) and value not in enum_values:
        return f"{path} value must be one of {enum_values!r}"

    expected_type = schema.get("type")
    if expected_type is not None:
        type_error = _check_type(value, expected_type, path)
        if type_error is not None:
            return type_error

    if isinstance(value, dict):
        required = schema.get("required")
        if isinstance(required, list):
            for key in required:
                if isinstance(key, str) and key not in value:
                    return f"{path}.{key} is required"
        properties = schema.get("properties")
        props_map = properties if isinstance(properties, dict) else {}
        additional = schema.get("additionalProperties", True)
        for key, item_value in value.items():
            subschema = props_map.get(key)
            if isinstance(subschema, dict):
                err = validate_json_against_schema(
                    item_value, subschema, root=root_schema, path=f"{path}.{key}"
                )
                if err is not None:
                    return err
            elif additional is False:
                return f"{path}.{key} is not allowed"
            elif isinstance(additional, dict):
                err = validate_json_against_schema(
                    item_value, additional, root=root_schema, path=f"{path}.{key}"
                )
                if err is not None:
                    return err

    if isinstance(value, list):
        min_items = schema.get("minItems")
        if isinstance(min_items, int) and len(value) < min_items:
            return f"{path} requires at least {min_items} items"
        max_items = schema.get("maxItems")
        if isinstance(max_items, int) and len(value) > max_items:
            return f"{path} allows at most {max_items} items"
        items_schema = schema.get("items")
        if isinstance(items_schema, dict):
            for idx, element in enumerate(value):
                err = validate_json_against_schema(
                    element, items_schema, root=root_schema, path=f"{path}[{idx}]"
                )
                if err is not None:
                    return err

    if isinstance(value, str):
        min_len = schema.get("minLength")
        if isinstance(min_len, int) and len(value) < min_len:
            return f"{path} must be at least {min_len} chars"
        max_len = schema.get("maxLength")
        if isinstance(max_len, int) and len(value) > max_len:
            return f"{path} must be at most {max_len} chars"

    return None


def _resolve_ref(root: dict[str, Any], ref: str) -> dict[str, Any] | None:
    if not ref.startswith("#/"):
        return None
    current: Any = root
    for segment in ref[2:].split("/"):
        if not isinstance(current, dict):
            return None
        current = current.get(segment)
    return current if isinstance(current, dict) else None


def _check_type(value: object, expected: object, path: str) -> str | None:
    types = expected if isinstance(expected, list) else [expected]
    for kind in types:
        if kind == "null" and value is None:
            return None
        if kind == "boolean" and isinstance(value, bool):
            return None
        if kind == "integer" and isinstance(value, int) and not isinstance(value, bool):
            return None
        if (
            kind == "number"
            and isinstance(value, (int, float))
            and not isinstance(value, bool)
        ):
            return None
        if kind == "string" and isinstance(value, str):
            return None
        if kind == "array" and isinstance(value, list):
            return None
        if kind == "object" and isinstance(value, dict):
            return None
    return f"{path} expected type {expected!r}"


def _parse_json_object(raw: str | None) -> tuple[dict[str, Any] | None, str | None]:
    if raw is None or not raw.strip():
        return None, "empty response"
    text = raw.strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if len(lines) >= 3 and lines[-1].strip() == "```":
            text = "\n".join(lines[1:-1]).strip()
    try:
        parsed = json.loads(text)
    except ValueError as exc:
        return None, f"invalid json: {exc}"
    if not isinstance(parsed, dict):
        return None, "top-level json value must be an object"
    return parsed, None


def _inject_json_object_guidance(
    messages: Sequence[dict[str, Any]],
    schema: dict[str, Any],
) -> list[dict[str, Any]]:
    schema_json = json.dumps(schema, ensure_ascii=False, separators=(",", ":"))
    copied = [dict(message) for message in messages]
    serialized = json.dumps(copied, ensure_ascii=False).casefold()
    guidance = (
        "请严格按照下方 JSON Schema 仅输出合法 json 对象，禁止附加说明文本：\n"
        f"{schema_json}"
    )
    if "json" in serialized and schema_json in json.dumps(copied, ensure_ascii=False):
        return copied
    return [{"role": "system", "content": guidance}, *copied]


class OfficialChatTransport:
    """Direct HTTP Chat Completions client for Volcengine, DeepSeek, and OpenAI."""

    def __init__(
        self,
        *,
        engine: AiProviderEngine,
        base_url: str,
        model: str,
        api_key: str,
        timeout_seconds: float,
        maximum_bytes: int,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._engine = engine
        self._base_url = normalize_official_base_url(engine, base_url)
        self._model = model.strip()
        self._api_key = api_key.strip()
        self._timeout = timeout_seconds
        self._maximum = maximum_bytes
        self._transport = transport
        self._structured_mode: StructuredOutputMode = structured_output_mode_for_engine(
            engine
        )

    @property
    def engine(self) -> AiProviderEngine:
        return self._engine

    @property
    def model(self) -> str:
        return self._model

    @property
    def structured_mode(self) -> StructuredOutputMode:
        return self._structured_mode

    async def complete_turn(
        self,
        *,
        messages: Sequence[dict[str, Any]],
        tools: Sequence[dict[str, Any]] | None = None,
        tool_choice: str | None = None,
        response_schema: dict[str, Any] | None = None,
        timeout_seconds: float | None = None,
        cancel_event: asyncio.Event | None = None,
    ) -> ChatTurnResponse:
        outbound_messages = (
            _inject_json_object_guidance(messages, response_schema)
            if response_schema is not None and self._structured_mode == "json_object"
            else [dict(msg) for msg in messages]
        )
        body: dict[str, Any] = {
            "model": self._model,
            "stream": False,
            "messages": outbound_messages,
        }
        if tools:
            body["tools"] = list(tools)
            if tool_choice is not None:
                body["tool_choice"] = tool_choice
        if response_schema is not None:
            if self._structured_mode == "json_schema":
                body["response_format"] = {
                    "type": "json_schema",
                    "json_schema": {
                        "name": "framefetch_analysis",
                        "strict": True,
                        "schema": response_schema,
                    },
                }
            else:
                body["response_format"] = {"type": "json_object"}

        payload = await request_json(
            "POST",
            f"{self._base_url}/chat/completions",
            engine=self._engine,
            headers={"Authorization": f"Bearer {self._api_key}"},
            body=body,
            timeout_seconds=timeout_seconds or self._timeout,
            maximum_bytes=self._maximum,
            transport=self._transport,
            cancel_event=cancel_event,
        )
        turn = _parse_turn_response(payload)
        if turn.tool_calls and not tools:
            raise AnalysisCliError("invalid_model_output", outcome_known=True)
        return turn

    async def complete_structured(
        self,
        *,
        messages: Sequence[dict[str, Any]],
        schema: dict[str, Any],
        timeout_seconds: float | None = None,
        maximum_result_bytes: int | None = None,
        cancel_event: asyncio.Event | None = None,
    ) -> dict[str, Any]:
        turn = await self.complete_turn(
            messages=messages,
            response_schema=schema,
            timeout_seconds=timeout_seconds,
            cancel_event=cancel_event,
        )
        parsed, schema_err = parse_and_validate_json_response(turn.content, schema)
        if schema_err is not None and self._structured_mode == "json_object":
            repair_messages = build_schema_repair_turn_messages(
                messages, turn.content, schema_err
            )
            turn = await self.complete_turn(
                messages=repair_messages,
                response_schema=schema,
                timeout_seconds=timeout_seconds,
                cancel_event=cancel_event,
            )
            parsed, schema_err = parse_and_validate_json_response(turn.content, schema)
        return enforce_structured_result(
            parsed,
            schema_err,
            maximum_result_bytes=maximum_result_bytes or self._maximum,
        )


def parse_and_validate_json_response(
    raw: str | None,
    schema: dict[str, Any],
) -> tuple[dict[str, Any] | None, str | None]:
    parsed, parse_err = _parse_json_object(raw)
    if parsed is None:
        return None, parse_err
    schema_err = validate_json_against_schema(parsed, schema)
    return parsed, schema_err


def build_schema_repair_turn_messages(
    messages: Sequence[dict[str, Any]],
    previous_content: str | None,
    schema_err: str,
) -> list[dict[str, Any]]:
    return [
        *messages,
        {"role": "assistant", "content": previous_content or ""},
        {
            "role": "user",
            "content": (
                f"上一次返回的 json 未通过 Schema 校验（{schema_err}）。"
                "请严格修复并仅返回一个符合 JSON Schema 的合法 json 对象。"
            ),
        },
    ]


def enforce_structured_result(
    parsed: dict[str, Any] | None,
    schema_err: str | None,
    *,
    maximum_result_bytes: int,
) -> dict[str, Any]:
    if parsed is None or schema_err is not None:
        raise AnalysisCliError("invalid_model_output", outcome_known=True)
    if len(json.dumps(parsed, ensure_ascii=False).encode()) > maximum_result_bytes:
        raise AnalysisCliError("analysis_resource_limit", outcome_known=True)
    return parsed


def _parse_turn_response(payload: dict[str, Any]) -> ChatTurnResponse:
    try:
        choice = payload["choices"][0]
        if not isinstance(choice, dict):
            raise ValueError("choice must be an object")
        message = choice["message"]
        if not isinstance(message, dict):
            raise ValueError("message must be an object")
    except (KeyError, IndexError, TypeError, ValueError):
        raise AnalysisCliError("invalid_model_output", outcome_known=True) from None

    if message.get("refusal"):
        raise AnalysisCliError("invalid_model_output", outcome_known=True)

    finish_reason = (
        str(choice["finish_reason"])
        if choice.get("finish_reason") is not None
        else None
    )
    tool_calls = _parse_tool_calls(message.get("tool_calls"))
    content_raw = message.get("content")
    content = content_raw if isinstance(content_raw, str) else None

    # A truncated batch may still contain syntactically valid functions.
    # Validate the entire turn before any tool can observe the workspace.
    expected_reasons = {"tool_calls"} if tool_calls else {"stop", None}
    if finish_reason not in expected_reasons:
        raise AnalysisCliError("invalid_model_output", outcome_known=True)

    return ChatTurnResponse(
        content=content,
        tool_calls=tool_calls,
        finish_reason=finish_reason,
        raw_message=dict(message),
    )


def _parse_tool_calls(raw: object) -> tuple[ToolCallRequest, ...]:
    if raw is None:
        return ()
    if not isinstance(raw, list):
        raise AnalysisCliError("invalid_model_output", outcome_known=True)
    calls: list[ToolCallRequest] = []
    ids: set[str] = set()
    for item in raw:
        if not isinstance(item, dict) or item.get("type") != "function":
            raise AnalysisCliError("invalid_model_output", outcome_known=True)
        call_id = item.get("id")
        fn = item.get("function")
        if (
            not isinstance(call_id, str)
            or not call_id.strip()
            or call_id in ids
            or not isinstance(fn, dict)
            or not isinstance(fn.get("name"), str)
            or not fn["name"].strip()
            or not isinstance(fn.get("arguments"), str)
        ):
            raise AnalysisCliError("invalid_model_output", outcome_known=True)
        ids.add(call_id)
        calls.append(
            ToolCallRequest(
                id=call_id,
                name=fn["name"],
                arguments_json=fn["arguments"],
            )
        )
    return tuple(calls)
