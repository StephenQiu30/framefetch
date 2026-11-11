"""High-level helpers for building and invoking OfficialChatTransport."""

from __future__ import annotations

import asyncio
import json
from typing import Any, Protocol

import httpx

from app.integrations.ai_api.chat import ChatTurnResponse, OfficialChatTransport
from app.integrations.ai_api.config import ApiAdapterConfig
from app.services.ai_provider_models import AiProviderEngine


class StructuredModel(Protocol):
    async def complete_turn(
        self,
        *,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        tool_choice: str | None = None,
        response_schema: dict[str, Any] | None = None,
        timeout_seconds: float | None = None,
        cancel_event: asyncio.Event | None = None,
    ) -> ChatTurnResponse: ...

    async def complete_structured(
        self,
        *,
        messages: list[dict[str, Any]],
        schema: dict[str, Any],
        timeout_seconds: float | None = None,
        maximum_result_bytes: int | None = None,
        cancel_event: asyncio.Event | None = None,
    ) -> dict[str, Any]: ...


def build_model(
    config: ApiAdapterConfig,
    api_key: str,
    *,
    engine: AiProviderEngine,
    transport: httpx.AsyncBaseTransport | None = None,
) -> OfficialChatTransport:
    return OfficialChatTransport(
        engine=engine,
        base_url=config.base_url,
        model=config.model,
        api_key=api_key,
        timeout_seconds=config.timeout_seconds,
        maximum_bytes=config.max_stdout_bytes,
        transport=transport,
    )


async def invoke_structured(
    model: StructuredModel,
    *,
    prompt: str,
    schema: dict[str, Any],
    content: list[dict[str, Any]] | None,
    timeout_seconds: float,
    maximum_result_bytes: int,
    cancel_event: asyncio.Event | None = None,
) -> dict[str, Any]:
    schema_json = json.dumps(schema, ensure_ascii=False, separators=(",", ":"))
    message_content = (
        [dict(part) for part in content]
        if content
        else [{"type": "text", "text": prompt}]
    )
    message_content[0] = {
        **message_content[0],
        "text": f"{message_content[0]['text']}\nJSON Schema：\n{schema_json}\n",
    }
    return await model.complete_structured(
        messages=[{"role": "user", "content": message_content}],
        schema=schema,
        timeout_seconds=timeout_seconds,
        maximum_result_bytes=maximum_result_bytes,
        cancel_event=cancel_event,
    )
