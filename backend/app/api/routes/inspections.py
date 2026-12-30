from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response, status

from app.api.admission import RateLimitAdmission, enforce_rate_limit
from app.api.deps import (
    IdempotencyKey,
    get_current_user,
    get_download_use_cases,
    get_runtime_settings,
)
from app.api.responses import ApiResponseRoute
from app.api.thumbnails import thumbnail_response, thumbnail_validator
from app.core.config import Settings
from app.core.runtime import DownloadUseCases
from app.schemas.inspections import (
    InspectionRequest,
    InspectionResponse,
    PublicInspectionPreview,
    PublicUrlInspectionSource,
)
from app.services.auth.models import CurrentUser

router = APIRouter(
    route_class=ApiResponseRoute, prefix="/inspections", tags=["inspections"]
)
User = Annotated[CurrentUser, Depends(get_current_user)]
UseCases = Annotated[DownloadUseCases, Depends(get_download_use_cases)]


@router.post(
    "",
    operation_id="inspectMedia",
    dependencies=[Depends(RateLimitAdmission("inspect"))],
    response_model=InspectionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="解析媒体信息",
)
async def inspect_media(
    body: InspectionRequest,
    idempotency_key: IdempotencyKey,
    user: User,
    use_cases: UseCases,
    response: Response,
) -> InspectionResponse:
    """校验公开媒体地址并返回可供选择的语义下载格式。"""
    if isinstance(body.source, PublicUrlInspectionSource):
        view = await use_cases.inspect_media(
            body.source.url,
            user.owner_hash,
            idempotency_key,
        )
    else:
        view = await use_cases.inspect_discovered_item(
            body.source.discovery_id,
            body.source.item_ref,
            user.owner_hash,
            idempotency_key,
        )
    response.headers["Location"] = f"/api/inspections/{view.id}"
    return InspectionResponse.from_view(view)


@router.get(
    "/{inspection_id}/thumbnail",
    operation_id="getInspectionThumbnail",
    response_class=Response,
    responses={
        304: {"description": "Private thumbnail unchanged"},
        200: {
            "description": "Private persisted media thumbnail",
            "content": {
                "image/avif": {"schema": {"type": "string", "format": "binary"}},
                "image/jpeg": {"schema": {"type": "string", "format": "binary"}},
                "image/png": {"schema": {"type": "string", "format": "binary"}},
                "image/webp": {"schema": {"type": "string", "format": "binary"}},
            },
        },
    },
    summary="读取持久化媒体封面",
)
async def get_inspection_thumbnail(
    request: Request,
    inspection_id: UUID,
    user: User,
    use_cases: UseCases,
) -> Response:
    """读取当前用户拥有且存储在私有对象存储中的媒体封面。"""
    thumbnail = await use_cases.get_thumbnail(
        inspection_id, user.owner_hash, matches=thumbnail_validator(request)
    )
    return thumbnail_response(thumbnail)


@router.get(
    "/{inspection_id}",
    operation_id="getInspection",
    response_model=InspectionResponse,
    summary="查询媒体解析结果",
)
async def get_inspection(
    inspection_id: UUID,
    user: User,
    use_cases: UseCases,
) -> InspectionResponse:
    """查询当前登录用户拥有的媒体解析结果。"""
    view = await use_cases.get_inspection(inspection_id, user.owner_hash)
    return InspectionResponse.from_view(view)


@router.post(
    "/preview",
    operation_id="previewPublicVideo",
    response_model=PublicInspectionPreview,
    summary="预览公开抖音视频",
)
async def preview_public_video(
    body: PublicUrlInspectionSource,
    request: Request,
    response: Response,
    use_cases: UseCases,
    settings: Annotated[Settings, Depends(get_runtime_settings)],
) -> PublicInspectionPreview:
    """只返回公开作品信息，不保存解析记录或签发下载凭据。"""
    await enforce_rate_limit(
        request, "inspect", "public-preview", settings, include_client_ip=True
    )
    result = await use_cases.inspect_media.preview(body.url)
    response.headers["Cache-Control"] = "no-store"
    return PublicInspectionPreview(
        title=result.title,
        source_url=f"https://www.douyin.com/video/{result.provider_media_id}",
        duration_seconds=result.duration_seconds,
        thumbnail=result.thumbnail_data_url,
        formats=list(dict.fromkeys(item.display_name for item in result.formats)),
    )
