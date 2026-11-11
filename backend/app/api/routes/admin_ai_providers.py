from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Response, status

from app.api.deps import get_ai_provider_service, get_current_admin
from app.api.responses import ApiResponseRoute
from app.schemas.ai_providers import (
    AiProviderConnectionTestResponse,
    AiProviderProfileListResponse,
    AiProviderProfileResponse,
    ConfigureAiProviderRequest,
    TestAiProviderConnectionRequest,
)
from app.services.ai_provider_models import AiProviderEngine
from app.services.ai_providers import AiProviderService
from app.services.auth.models import CurrentUser

router = APIRouter(
    route_class=ApiResponseRoute, prefix="/admin/ai-providers", tags=["admin"]
)
Admin = Annotated[CurrentUser, Depends(get_current_admin)]
Providers = Annotated[AiProviderService, Depends(get_ai_provider_service)]


@router.get(
    "",
    operation_id="listAiProviderProfiles",
    summary="查看内置官方 AI 服务配置状态",
)
async def list_ai_provider_profiles(
    admin: Admin,
    providers: Providers,
) -> AiProviderProfileListResponse:
    items = tuple(
        AiProviderProfileResponse.from_domain(item)
        for item in await providers.list_services(admin)
    )
    available = await providers.agent_available(admin)
    return AiProviderProfileListResponse(items=items, agent_available=available)


@router.post(
    "/test",
    operation_id="testAiProviderConnection",
    summary="探测官方 AI 服务端点与模型可用性",
)
async def test_ai_provider_connection(
    body: TestAiProviderConnectionRequest,
    admin: Admin,
    providers: Providers,
) -> AiProviderConnectionTestResponse:
    values = body.service_values()
    result = await providers.test_connection(
        admin,
        engine=body.engine,
        preset_id=values["preset_id"],  # type: ignore[arg-type]
        model=values["model"],  # type: ignore[arg-type]
        api_key=values["api_key"],  # type: ignore[arg-type]
    )
    return AiProviderConnectionTestResponse.from_domain(result)


@router.put(
    "/{engine}",
    operation_id="configureAiProvider",
    summary="配置并启用内置官方 AI 服务",
)
async def configure_ai_provider(
    engine: AiProviderEngine,
    body: ConfigureAiProviderRequest,
    admin: Admin,
    providers: Providers,
) -> AiProviderProfileResponse:
    values = body.service_values()
    item = await providers.configure_service(
        admin,
        engine,
        preset_id=values["preset_id"],  # type: ignore[arg-type]
        model=values["model"],  # type: ignore[arg-type]
        api_key=values["api_key"],  # type: ignore[arg-type]
        activate=body.activate,
    )
    return AiProviderProfileResponse.from_domain(item)


@router.post(
    "/{engine}/activate",
    operation_id="activateAiProviderProfile",
    summary="启用已配置的官方 AI 服务",
)
async def activate_ai_provider_profile(
    engine: AiProviderEngine,
    admin: Admin,
    providers: Providers,
) -> AiProviderProfileResponse:
    item = await providers.activate_service(admin, engine)
    return AiProviderProfileResponse.from_domain(item)


@router.delete(
    "/{engine}",
    operation_id="deleteAiProviderProfile",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="清除官方 AI 服务已保存密钥与配置",
)
async def delete_ai_provider_profile(
    engine: AiProviderEngine,
    admin: Admin,
    providers: Providers,
) -> Response:
    await providers.clear_service(admin, engine)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
