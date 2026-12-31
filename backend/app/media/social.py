"""Public post locators. Never treat a post URL as permission to save it."""

import re
from urllib.parse import SplitResult, parse_qs, urlsplit

from app.media.contracts import Rejected

YOUTUBE_HOSTS = ("youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be")
DOUYIN_HOSTS = (
    "douyin.com",
    "www.douyin.com",
    "m.douyin.com",
    "v.douyin.com",
    "www.iesdouyin.com",
    "iesdouyin.com",
)
X_HOSTS = (
    "x.com",
    "www.x.com",
    "mobile.x.com",
    "twitter.com",
    "www.twitter.com",
    "mobile.twitter.com",
    "m.twitter.com",
)
_X_POST = re.compile(
    r"/(?:[A-Za-z0-9_]{1,15}|i/web)/status/([1-9][0-9]{0,19})"
    r"(?:/video/([1-9][0-9]{0,2}))?/?"
)


def _share_query(parts: SplitResult, *allowed: str) -> dict[str, list[str]]:
    """Drop only known share fields after checking the complete locator."""
    query = parse_qs(parts.query, keep_blank_values=True)
    if parts.fragment and not re.fullmatch(r"t=[0-9hms]+", parts.fragment):
        raise Rejected("ambiguous_source")
    if any(
        key not in allowed and not re.fullmatch(r"utm_[a-zA-Z0-9_]+", key)
        for key in query
    ):
        raise Rejected("ambiguous_source")
    return query


def youtube_url(url: str) -> str:
    """Require one video ID in exactly one of the supported locations."""
    parts = urlsplit(url)
    host = (parts.hostname or "").rstrip(".")
    query = _share_query(
        parts,
        "v",
        "si",
        "t",
        "start",
        "feature",
        "source",
        "pp",
        "ab_channel",
        "share",
    )
    if host not in YOUTUBE_HOSTS:
        raise Rejected("ambiguous_source")
    ids = query.get("v", [])
    if host != "youtu.be" and parts.path == "/watch":
        key = ids[0] if len(ids) == 1 else ""
    else:
        prefix = "/" if host == "youtu.be" else "/shorts/"
        if ids or not parts.path.startswith(prefix):
            raise Rejected("ambiguous_source")
        key = parts.path.removeprefix(prefix).removesuffix("/")
    if not re.fullmatch(r"[\w-]{11}", key, re.ASCII):
        raise Rejected("ambiguous_source")
    return "https://www.youtube.com/watch?v=" + key


def douyin_url(url: str) -> str:
    """Keep a share locator until its numeric work can be confirmed."""
    parts = urlsplit(url)
    host = (parts.hostname or "").rstrip(".")
    if host not in DOUYIN_HOSTS:
        raise Rejected("visibility_unverified")
    _share_query(
        parts,
        "share_app_id",
        "share_from",
        "share_version",
        "source",
        "region",
        "mid",
        "timestamp",
        "from_ssr",
        "lang",
        "s",
        "t",
    )
    if host == "v.douyin.com":
        if not re.fullmatch(r"/[a-zA-Z0-9_-]+/?", parts.path):
            raise Rejected("ambiguous_source")
        return f"https://{host}{parts.path}"
    share = host in ("www.iesdouyin.com", "iesdouyin.com")
    prefix = "/share/video/" if share else "/video/"
    match = re.fullmatch(prefix + r"([1-9][0-9]{0,19})/?", parts.path)
    if not match:
        raise Rejected("ambiguous_source")
    if share:
        return f"https://{host}{parts.path}"
    return "https://www.douyin.com/video/" + match[1]


def x_target(url: str) -> tuple[str, int | None]:
    """Read the original post ID and optional one-based attachment position."""
    parts = urlsplit(url)
    _share_query(parts, "s", "t", "ref_src", "source", "lang")
    match = _X_POST.fullmatch(parts.path)
    if (parts.hostname or "").rstrip(".") not in X_HOSTS or not match:
        raise Rejected("ambiguous_source")
    return match[1], int(match[2]) if match[2] else None


def x_post(url: str) -> str:
    """Keep the post and attachment position, never an account or share token."""
    post, position = x_target(url)
    suffix = f"/video/{position}" if position else ""
    return f"https://x.com/i/web/status/{post}{suffix}"


PEERTUBE_UUID = r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
_PEERTUBE_SHORT = r"[a-km-zA-HJ-NP-Z1-9]{22}"
PEERTUBE_ID = rf"^(?:{_PEERTUBE_SHORT}|{PEERTUBE_UUID})$"


def framatube_url(work: str) -> str:
    """Construct a fixed public work locator without accepting a target URL."""
    if not re.fullmatch(PEERTUBE_ID, work):
        raise Rejected("ambiguous_source")
    return f"https://framatube.org/w/{work}"
