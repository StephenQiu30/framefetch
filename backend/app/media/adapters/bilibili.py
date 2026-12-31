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

    def _catalog(self, **identity: str) -> dict:
        endpoint = "https://api.bilibili.com/x/web-interface/view?" + urlencode(
            identity
        )
        with self.client.urlopen(endpoint) as response:
            metadata = json.load(response)
        if metadata.get("code") != 0 or not isinstance(
            metadata.get("data"), dict
        ):
            raise Rejected("visibility_unverified")
        return metadata["data"]

    def _player(self, url: str) -> tuple[str, dict]:
        """Resolve the embedded player's optional part ID before extraction."""
        entry = urlsplit(url)
        if entry.path != "/player.html":
            raise Rejected("ambiguous_source")
        query = parse_qs(entry.query, keep_blank_values=True)
        for key, pattern in (
            ("bvid", r"BV[0-9A-Za-z]{10}"),
            ("aid", r"[1-9][0-9]*"),
            ("cid", r"[1-9][0-9]*"),
        ):
            values = query.get(key, [])
            if values and (
                len(values) != 1 or not re.fullmatch(pattern, values[0])
            ):
                raise Rejected("ambiguous_source")
        page = query.get("p", []) + query.get("page", [])
        if page and (
            len(page) != 1 or not re.fullmatch("[1-9][0-9]{0,5}", page[0])
        ):
            raise Rejected("ambiguous_source")
        key = "bvid" if "bvid" in query else "aid"
        if key not in query:
            raise Rejected("ambiguous_source")
        data = self._catalog(**{key: query[key][0]})
        for field in ("aid", "bvid"):
            if field in query and query[field] != [str(data.get(field))]:
                raise Rejected("context_changed")
        bvid = data.get("bvid")
        if not isinstance(bvid, str) or not re.fullmatch(
            r"BV[0-9A-Za-z]{10}", bvid
        ):
            raise Rejected("context_changed")
        if "cid" in query:
            matches = [
                part.get("page")
                for part in data.get("pages") or []
                if str(part.get("cid")) == query["cid"][0]
            ]
            if (
                len(matches) != 1
                or type(matches[0]) is not int
                or matches[0] < 1
            ):
                raise Rejected("context_changed")
            if page and int(page[0]) != matches[0]:
                raise Rejected("context_changed")
            page = [str(matches[0])]
        address = f"https://www.bilibili.com/video/{bvid}/"
        return address + ("?p=" + page[0] if page else ""), data

    def resolve(self, url: str) -> MediaInfo:
        catalog = None
        if (urlsplit(url).hostname or "").rstrip(".") == "player.bilibili.com":
            url, catalog = self._player(url)
        else:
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
        if catalog is None:
            catalog = self._catalog(bvid=bvid)
        work, duration = bilibili_facts(catalog, bvid, page)
        return describe(
            info,
            work=work,
            duration=duration,
            duration_source="part_catalog",
            public_evidence="catalog_rights",
        )
