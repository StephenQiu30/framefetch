"""Bounded multi-turn tool loop over StructuredModel.complete_turn."""

from __future__ import annotations

import asyncio
import hashlib
import json
from collections.abc import Sequence
from typing import Any

from app.integrations.ai_api.chat import (
    ToolCallRequest,
    build_schema_repair_turn_messages,
    enforce_structured_result,
    parse_and_validate_json_response,
)
from app.integrations.ai_api.client import StructuredModel
from app.integrations.ai_api.errors import AnalysisCliError
from app.integrations.ai_api.tools import AnalysisToolRuntime, ExecutedToolResult


class BoundedToolLoop:
    """Run bounded tool turns, block duplicate loops, and check output schema."""

    def __init__(self, *, max_steps: int = 16) -> None:
        if isinstance(max_steps, bool) or max_steps <= 0:
            raise ValueError("max_steps must be positive")
        self._max_steps = max_steps

    async def run(
        self,
        *,
        model: StructuredModel,
        runtime: AnalysisToolRuntime,
        initial_messages: Sequence[dict[str, Any]],
        schema: dict[str, Any],
        timeout_seconds: float,
        maximum_result_bytes: int,
        cancel_event: asyncio.Event | None = None,
    ) -> dict[str, Any]:
        messages: list[dict[str, Any]] = [dict(msg) for msg in initial_messages]
        openai_tools = runtime.openai_tools() or None
        last_turn_signatures: set[tuple[str, str]] = set()

        for step in range(self._max_steps + 1):
            _raise_if_cancelled(cancel_event)
            turn = await model.complete_turn(
                messages=messages,
                tools=openai_tools,
                response_schema=schema,
                timeout_seconds=timeout_seconds,
                cancel_event=cancel_event,
            )
            _raise_if_cancelled(cancel_event)

            if not turn.tool_calls:
                parsed, schema_err = parse_and_validate_json_response(
                    turn.content, schema
                )
                mode = getattr(model, "structured_mode", "json_schema")
                if schema_err is not None and mode == "json_object":
                    _raise_if_cancelled(cancel_event)
                    repair_messages = build_schema_repair_turn_messages(
                        messages, turn.content, schema_err
                    )
                    repaired_turn = await model.complete_turn(
                        messages=repair_messages,
                        tools=None,
                        response_schema=schema,
                        timeout_seconds=timeout_seconds,
                        cancel_event=cancel_event,
                    )
                    _raise_if_cancelled(cancel_event)
                    parsed, schema_err = parse_and_validate_json_response(
                        repaired_turn.content, schema
                    )
                return enforce_structured_result(
                    parsed,
                    schema_err,
                    maximum_result_bytes=maximum_result_bytes,
                )

            if step >= self._max_steps:
                raise AnalysisCliError("analysis_resource_limit", outcome_known=True)

            messages.append(_assistant_message(turn.raw_message))
            pending_images: list[tuple[str, str]] = []
            current_signatures: set[tuple[str, str]] = set()

            for tool_call in turn.tool_calls:
                _raise_if_cancelled(cancel_event)
                signature = _tool_signature(tool_call)
                if signature in last_turn_signatures or signature in current_signatures:
                    result = ExecutedToolResult(
                        tool_call_id=tool_call.id,
                        tool_name=tool_call.name,
                        text=(
                            f"Duplicate consecutive tool call rejected for "
                            f"'{tool_call.name}' with identical arguments. Use the "
                            "evidence already observed above, choose different "
                            "arguments, or return the final JSON object."
                        ),
                        is_error=True,
                    )
                else:
                    result = await runtime.execute(tool_call)
                    _raise_if_cancelled(cancel_event)
                current_signatures.add(signature)
                messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": tool_call.id,
                        "content": result.text,
                    }
                )
                pending_images.extend(result.image_data_urls)

            last_turn_signatures = current_signatures
            if pending_images:
                messages.append(
                    {
                        "role": "user",
                        "content": [
                            {
                                "type": "text",
                                "text": (
                                    "Visual evidence returned by the preceding "
                                    "tool calls:"
                                ),
                            },
                            *[
                                {"type": "image_url", "image_url": {"url": url}}
                                for _label, url in pending_images
                            ],
                        ],
                    }
                )

        raise AnalysisCliError("analysis_resource_limit", outcome_known=True)


def _raise_if_cancelled(cancel_event: asyncio.Event | None) -> None:
    if cancel_event is not None and cancel_event.is_set():
        raise asyncio.CancelledError


def _assistant_message(raw_message: dict[str, Any]) -> dict[str, Any]:
    message = dict(raw_message)
    message.setdefault("role", "assistant")
    return message


def _tool_signature(call: ToolCallRequest) -> tuple[str, str]:
    raw = call.arguments_json.strip() or "{}"
    try:
        parsed = json.loads(raw)
        canonical = json.dumps(
            parsed,
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
        )
    except ValueError:
        canonical = raw
    digest = hashlib.sha256(f"{call.name}:{canonical}".encode()).hexdigest()
    return call.name, digest
