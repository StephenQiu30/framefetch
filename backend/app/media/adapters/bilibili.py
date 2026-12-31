"""Bilibili entry normalization, part identity and catalog permissions."""

import json
import re
from dataclasses import dataclass
from urllib.parse import parse_qs, urlencode, urlsplit

from yt_dlp import YoutubeDL

from app.media.adapters.common import describe, extract
from app.media.contracts import MediaInfo, Rejected


def canonical(url: str) -> str:
    """Preserve the selected part while discarding sharing parameters."""
    parts = urlsplit(url)
    if (parts.hostname or "").rstrip(".") == "b23.tv":
        return url
    query = parse_qs(parts.query, keep_blank_values=True)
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


@dataclass
class Bilibili:
    """Bind the extracted part to the public directory before selection."""

    client: YoutubeDL

    def resolve(self, url: str) -> MediaInfo:
        url = canonical(url)
        info = extract(self.client, url)
        if info.get("extractor", "").lower() != "bilibili":
            raise Rejected("visibility_unverified")
        identity = str(info.get("id") or "")
        match = re.fullmatch(r"(BV[0-9A-Za-z]{10})(?:_p(\d+))?", identity)
        if not match:
            raise Rejected("context_changed")
        bvid, part = match.groups()
        page = int(part) if part else None
        requested = urlsplit(url)
        if (requested.hostname or "").rstrip(".") == "b23.tv":
            # For share links the work page can carry the actual part selector.
            landing = info.get("webpage_url")
            if landing:
                requested = urlsplit(canonical(landing))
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
        with self.client.urlopen(endpoint) as response:
            metadata = json.load(response)
        if metadata.get("code") != 0:
            raise Rejected("visibility_unverified")
        work, duration = bilibili_facts(metadata["data"], bvid, page)
        return describe(
            info,
            work=work,
            duration=duration,
            duration_source="part_catalog",
            public_evidence="catalog_rights",
        )
