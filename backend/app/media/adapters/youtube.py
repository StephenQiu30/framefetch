"""YouTube single-video aliases and identity checks."""

import re
from dataclasses import dataclass
from urllib.parse import parse_qs, urlsplit

from app.media.adapters.generic import Generic
from app.media.contracts import MediaInfo, Rejected


def canonical(url: str) -> str:
    """Canonicalize supported aliases without changing opaque addresses."""
    parts = urlsplit(url)
    host = (parts.hostname or "").rstrip(".")
    query = parse_qs(parts.query, keep_blank_values=True)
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
    return url


@dataclass
class YouTube:
    """Check that the returned video matches the requested watch ID."""

    generic: Generic

    def resolve(self, url: str) -> MediaInfo:
        url = canonical(url)
        media = self.generic.resolve(url)
        if media.platform != "youtube":
            raise Rejected("visibility_unverified")
        expected = parse_qs(urlsplit(url).query).get("v")
        if expected and media.work != f"youtube:{expected[0]}":
            raise Rejected("context_changed")
        return media
