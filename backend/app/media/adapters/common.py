"""Shared extraction and projection of upstream metadata inside adapters."""

from typing import Any
from urllib.parse import urlsplit

from yt_dlp import YoutubeDL

from app.media.contracts import MediaFormat, MediaInfo, Rejected
from app.media.sources import check_url


def extract(client: YoutubeDL, url: str) -> dict[str, Any]:
    """Keep raw metadata inside adapters and reject unsafe single-work inputs."""
    check_url(url)
    raw: Any = client.extract_info(url, download=False)
    info: dict[str, Any] = dict(raw) if isinstance(raw, dict) else {}
    if not info or info.get("entries") is not None:
        raise Rejected("ambiguous_source")
    if info.get("is_live") or info.get("live_status") == "is_upcoming":
        raise Rejected("content_unavailable")
    if info.get("has_drm") or info.get("availability") not in (None, "public"):
        raise Rejected("content_protected")
    webpage = info.get("webpage_url")
    if isinstance(webpage, str) and webpage:
        check_url(webpage)
    return info


def _candidate(raw: dict) -> MediaFormat:
    """Preserve missing values and discard vendor data and fragment URLs."""
    item = MediaFormat()
    for key in MediaFormat.__annotations__:
        if key in raw:
            item[key] = raw[key]
    item["fragments"] = bool(raw.get("fragments"))
    return item


def describe(
    info: dict,
    *,
    work: str,
    duration: float,
    duration_source: str,
    public_evidence: str,
) -> MediaInfo:
    """Project a platform's evidence and candidates onto the common contract."""
    page = info.get("webpage_url")
    return MediaInfo(
        platform=info["extractor"].lower(),
        work=work,
        title=info.get("title"),
        duration=duration,
        duration_source=duration_source,
        public_evidence=public_evidence,
        formats=tuple(_candidate(f) for f in info.get("formats") or [info]),
        page_host=urlsplit(page).hostname if page else None,
    )
