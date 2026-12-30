import re
from collections.abc import Callable

from fastapi import Request, Response

from app.services.downloads.thumbnail import ThumbnailContent


def thumbnail_validator(request: Request) -> Callable[[str], bool]:
    tags = ",".join(request.headers.getlist("if-none-match")).strip()
    if tags == "*":
        return lambda _: True
    known = {
        match[1]
        for item in tags.split(",")
        if (match := re.fullmatch(r'(?:W/)?"([0-9a-f]{64})"', item.strip()))
    }
    return known.__contains__


def thumbnail_response(result: ThumbnailContent) -> Response:
    headers = {
        "Cache-Control": "private, max-age=3600",
        "ETag": f'"{result.sha256}"',
        "Vary": "Cookie, Authorization",
        "X-Content-Type-Options": "nosniff",
    }
    if result.content is None:
        return Response(status_code=304, headers=headers)
    return Response(
        content=result.content, media_type=result.content_type, headers=headers
    )
