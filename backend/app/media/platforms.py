"""Normalize only known public entry points and verify publisher metadata."""

import json
import re
from urllib.parse import parse_qs, urlencode, urlsplit

from app.media.sources import check_url


class Rejected(ValueError):
    """An allowlisted public failure reason."""


def canonical(url: str) -> str:
    """Keep episode selectors and never rewrite opaque signed URLs."""
    check_url(url)
    parts = urlsplit(url)
    host = parts.hostname
    query = parse_qs(parts.query, keep_blank_values=True)
    if host in {"www.youtube.com", "m.youtube.com", "youtube.com", "youtu.be"}:
        if "list" in query or len(query.get("v", [])) > 1:
            raise Rejected("ambiguous_source")
        if host == "youtu.be":
            key = parts.path.strip("/")
        elif parts.path == "/watch":
            key = query.get("v", [""])[0]
        elif parts.path.startswith("/shorts/"):
            key = parts.path.removeprefix("/shorts/").strip("/")
        else:
            return url
        if re.fullmatch(r"[\w-]{11}", key, re.ASCII):
            return "https://www.youtube.com/watch?v=" + key
    if host in {"www.bilibili.com", "m.bilibili.com", "bilibili.com"}:
        match = re.fullmatch(r"/video/(BV[0-9A-Za-z]{10})/?", parts.path)
        if match:
            page = query.get("p", [])
            if page and (
                len(page) != 1 or not re.fullmatch("[1-9][0-9]{0,5}", page[0])
            ):
                raise Rejected("ambiguous_source")
            return (
                "https://www.bilibili.com/video/"
                + match[1]
                + ("/?p=" + page[0] if page else "/")
            )
    return url


def bilibili_facts(
    data: dict, bvid: str, page: int | None
) -> tuple[str, float]:
    """Require independent public page evidence for exactly one part."""
    rights = data.get("rights") or {}
    if data.get("bvid") != bvid:
        raise Rejected("context_changed")
    if (
        data.get("state") != 0
        or rights.get("download") != 1
        or any(
            rights.get(key) != 0
            for key in ("pay", "ugc_pay", "ugc_pay_preview")
        )
        or rights.get("arc_pay")
        or rights.get("is_stein_gate")
        or any(
            data.get(k)
            for k in (
                "is_upower_exclusive",
                "is_upower_play",
                "is_upower_preview",
                "redirect_url",
            )
        )
    ):
        raise Rejected("content_protected")
    pages = data.get("pages") or []
    if not page and (len(pages) != 1 or data.get("videos") != 1):
        raise Rejected("ambiguous_source")
    target = [p for p in pages if p.get("page") == (page or 1)]
    if len(target) != 1 or not target[0].get("cid"):
        raise Rejected("context_changed")
    if not target[0].get("duration"):
        raise Rejected("duration_unverified")
    return f"{bvid}:{target[0]['cid']}", float(target[0]["duration"])


def evidence(ydl, info: dict, url: str) -> tuple[str, float]:
    """Identify a single work and its duration from non-stream metadata."""
    if not info or info.get("entries") is not None:
        raise Rejected("ambiguous_source")
    if info.get("is_live") or info.get("live_status") == "is_upcoming":
        raise Rejected("content_unavailable")
    if info.get("has_drm") or info.get("availability") not in (None, "public"):
        raise Rejected("content_protected")
    source = info.get("extractor", "").lower()
    identity = str(info.get("id") or "")
    if source == "bilibili":
        match = re.fullmatch(r"(BV[0-9A-Za-z]{10})(?:_p(\d+))?", identity)
        if not match:
            raise Rejected("context_changed")
        bvid, part = match.groups()
        page = int(part) if part else None
        requested = urlsplit(canonical(url))
        if (
            requested.hostname == "www.bilibili.com"
            and requested.path.startswith("/video/BV")
        ):
            expected = parse_qs(requested.query).get("p", ["1"])[0]
            if requested.path.split("/")[2] != bvid or int(expected) != (
                page or 1
            ):
                raise Rejected("context_changed")
        endpoint = "https://api.bilibili.com/x/web-interface/view?" + urlencode(
            {"bvid": bvid}
        )
        with ydl.urlopen(endpoint) as response:
            metadata = json.load(response)
        if metadata.get("code") != 0:
            raise Rejected("visibility_unverified")
        return bilibili_facts(metadata["data"], bvid, page)
    if not info.get("duration"):
        raise Rejected("duration_unverified")
    if (
        not identity
        or not source
        or (source != "archive.org" and info.get("availability") != "public")
    ):
        raise Rejected("visibility_unverified")
    if source == "youtube" and parse_qs(urlsplit(url).query).get(
        "v", [identity]
    ) != [identity]:
        raise Rejected("context_changed")
    return f"{source}:{identity}", float(info["duration"])
