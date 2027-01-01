"""Recover evidence discarded by the upstream Douyin metadata conversion."""

import math
import re
from dataclasses import dataclass
from http.client import HTTPException, HTTPSConnection
from typing import Any, cast
from urllib.parse import urljoin, urlsplit

from yt_dlp import YoutubeDL
from yt_dlp.extractor.tiktok import DouyinIE as UpstreamDouyinIE

from app.media.adapters.common import describe, extract
from app.media.adapters.diagnostics import access_reason, diagnostics
from app.media.contracts import MediaInfo, Rejected
from app.media.social import DOUYIN_HOSTS, douyin_url
from app.media.sources import submission_url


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
        not isinstance(milliseconds, (int, float))
        or isinstance(milliseconds, bool)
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
        # The upstream parser merges play_addr and download_addr into one
        # ranked list. Only the latter describes a downloadable file.
        video = aweme_detail["video"]
        download = video.get("download_addr")
        urls = download.get("url_list") if isinstance(download, dict) else None
        if not isinstance(urls, list) or any(
            value is not None and not isinstance(value, str) for value in urls
        ):
            raise Rejected("visibility_unverified")
        # Empty entries in a download item are not alternate resources.
        # Never fill them from play_addr or modify a signed URL.
        urls = [value for value in urls if value and value.strip()]
        if not urls:
            raise Rejected("visibility_unverified")
        permitted = {
            key: video[key]
            for key in (
                "width",
                "height",
                "duration",
                "has_watermark",
            )
            if key in video
        }
        permitted["download_addr"] = {**download, "url_list": urls}
        result = super()._parse_aweme_video_app(
            {**aweme_detail, "video": permitted}
        )
        # Only this one download item can attest that different hosts serve
        # one file. Preserve its group before yt-dlp numbers duplicate labels.
        uri = download.get("uri")
        size = download.get("data_size")
        if (
            len(urls) > 1
            and isinstance(uri, str)
            and re.fullmatch(r"[A-Za-z0-9_-]+(?:/[A-Za-z0-9._-]+)*", uri)
            and type(size) is int
            and size > 0
        ):
            mirrors = set(urls)
            for item in result.get("formats") or ():
                if (
                    item.get("url") in mirrors
                    and item.get("filesize") == size
                    and item.get("vcodec") != "none"
                ):
                    item["download_group"] = item.get("format_id")
        result["original_video_seconds"] = seconds
        return result


def _redirect(url: str) -> str:
    """Read only one redirect, without following it or forwarding cookies."""
    parts = urlsplit(url)
    if not parts.hostname:
        raise Rejected("visibility_unverified")
    conn = HTTPSConnection(parts.hostname, timeout=15)
    try:
        conn.request("GET", parts.path)
        with conn.getresponse() as response:
            if response.status in (301, 302, 303, 307, 308):
                location = response.getheader("Location")
                if location:
                    return urljoin(url, location)
            if response.status == 403:
                raise Rejected("network_blocked")
            if response.status == 429:
                raise Rejected("rate_limited")
            if response.status in (404, 410):
                raise Rejected("content_unavailable")
            if response.status >= 500 or response.status == 408:
                raise Rejected("transient")
            raise Rejected("visibility_unverified")
    except HTTPException as exc:
        raise Rejected("resolve_failed") from exc
    finally:
        conn.close()


def _work_page(url: str) -> str:
    """Bound short links to one public work before invoking the extractor."""
    current = douyin_url(url)
    seen = set()
    expected = None
    while True:
        parts = urlsplit(current)
        if parts.hostname != "v.douyin.com":
            key = parts.path.rstrip("/").rsplit("/", 1)[1]
            if expected and expected != key:
                raise Rejected("context_changed")
            if parts.hostname == "www.douyin.com":
                return current
            expected = key
        if current in seen or len(seen) >= 3:
            raise Rejected("ambiguous_source")
        seen.add(current)
        target = _redirect(current)
        hop = urlsplit(target)
        if (
            hop.scheme != "https"
            or hop.hostname not in DOUYIN_HOSTS
            or hop.port not in (None, 443)
        ):
            raise Rejected("visibility_unverified")
        current = submission_url(target)


@dataclass
class Douyin:
    """Check the input, resolved work page and detail against one identity."""

    client: YoutubeDL

    def resolve(self, url: str) -> MediaInfo:
        url = _work_page(url)
        expected = url.rsplit("/", 1)[1]
        cast(Any, self.client).add_info_extractor(DouyinIE())
        with diagnostics(self.client, _detail_reason):
            info = extract(self.client, url)
        if info.get("extractor", "").lower() != "douyin":
            raise Rejected("visibility_unverified")
        actual = str(info.get("id") or "")
        page = info.get("webpage_url")
        if expected != actual or (page and douyin_url(page) != url):
            raise Rejected("context_changed")
        if not info.get("original_video_seconds"):
            raise Rejected("duration_unverified")
        for item in info.get("formats") or ():
            if group := item.pop("download_group", None):
                # Scoped to this resolution. The common selector still checks
                # the bound work, duration, track properties and exact size.
                item["format_id"] = group
        return describe(
            info,
            work=f"douyin:{actual}",
            duration=float(info["original_video_seconds"]),
            duration_source="video_detail",
            public_evidence="public_download_allowed",
        )
