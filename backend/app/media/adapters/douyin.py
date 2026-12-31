"""Recover evidence discarded by the upstream Douyin metadata conversion."""

import math
import re
from dataclasses import dataclass
from urllib.parse import urlsplit

from yt_dlp import YoutubeDL
from yt_dlp.extractor.tiktok import DouyinIE as UpstreamDouyinIE

from app.media.adapters.common import describe, extract
from app.media.adapters.diagnostics import access_reason, diagnostics
from app.media.contracts import MediaInfo, Rejected

HOSTS = ("douyin.com", "www.douyin.com", "m.douyin.com", "v.douyin.com")


def _detail_reason(message: str) -> str | None:
    """Never infer login or a verification challenge from a cookie hint."""
    if "web detail json" in message:
        if reason := access_reason(message):
            return reason
        if "http error 403" in message:
            return "network_blocked"
        if "http error 429" in message:
            return "rate_limited"
        if re.search(r"http error (?:408|5\d\d)\b|timed? ?out", message):
            return "transient"
        if re.search(r"http error (?:404|410)\b", message):
            return "content_unavailable"
    if "fresh cookies" in message:
        return "resolve_failed"
    return None


def _video_duration(detail: dict) -> float:
    """Only the original video duration in milliseconds is independent evidence."""
    if detail.get("images") or detail.get("image_post_info"):
        raise Rejected("ambiguous_source")
    status = detail.get("status") or {}
    control = detail.get("video_control") or {}
    video = detail.get("video") or {}
    if not all(isinstance(field, dict) for field in (status, control, video)):
        raise Rejected("resolve_failed")
    if status.get("is_delete") or detail.get("live_room"):
        raise Rejected("content_unavailable")
    if (
        status.get("private_status")
        or status.get("is_private")
        or control.get("allow_download") is False
        or detail.get("is_preview")
        or video.get("is_preview")
        or detail.get("is_paid")
        or detail.get("is_drm")
    ):
        raise Rejected("content_protected")
    if (
        type(status.get("private_status")) is not int
        or status.get("private_status") != 0
        or control.get("allow_download") is not True
    ):
        raise Rejected("visibility_unverified")
    milliseconds = video.get("duration")
    if (
        type(milliseconds) not in (int, float)
        or not math.isfinite(milliseconds)
        or milliseconds <= 0
    ):
        raise Rejected("duration_unverified")
    return milliseconds / 1000


class DouyinIE(UpstreamDouyinIE):
    """Reuse yt-dlp's request and parsing, preserving video-only provenance."""

    def _parse_aweme_video_app(self, aweme_detail: dict) -> dict:
        seconds = _video_duration(aweme_detail)
        if not aweme_detail.get("aweme_id"):
            raise Rejected("resolve_failed")
        result = super()._parse_aweme_video_app(aweme_detail)
        result["original_video_seconds"] = seconds
        return result


def _video_id(url: str) -> str | None:
    parts = urlsplit(url)
    host = (parts.hostname or "").rstrip(".")
    if host not in HOSTS:
        raise Rejected("visibility_unverified")
    if host == "v.douyin.com":
        if re.fullmatch(r"/[\w-]+/?", parts.path):
            return None
        raise Rejected("ambiguous_source")
    match = re.fullmatch(r"/video/([0-9]+)/?", parts.path)
    if not match:
        raise Rejected("ambiguous_source")
    return match[1]


@dataclass
class Douyin:
    """Check the input, resolved work page and detail against one identity."""

    client: YoutubeDL

    def resolve(self, url: str) -> MediaInfo:
        expected = _video_id(url)
        self.client.add_info_extractor(DouyinIE())
        with diagnostics(self.client, _detail_reason):
            info = extract(self.client, url)
        if info.get("extractor", "").lower() != "douyin":
            raise Rejected("visibility_unverified")
        actual = str(info.get("id") or "")
        page = info.get("webpage_url")
        if not expected and not page:
            raise Rejected("visibility_unverified")
        if (
            not actual
            or (expected and expected != actual)
            or (page and _video_id(page) != actual)
        ):
            raise Rejected("context_changed")
        if not info.get("original_video_seconds"):
            raise Rejected("duration_unverified")
        return describe(
            info,
            work=f"douyin:{actual}",
            duration=float(info["original_video_seconds"]),
            duration_source="video_detail",
            public_evidence="public_download_allowed",
        )
