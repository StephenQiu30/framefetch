"""Public post locators. Never treat a post URL as permission to save it."""

import re
from urllib.parse import urlsplit

from app.media.contracts import Rejected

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
    r"(/video/[1-9][0-9]{0,2})?/?"
)


def x_post(url: str) -> str:
    """Keep the post and attachment position, never an account or share token."""
    parts = urlsplit(url)
    match = _X_POST.fullmatch(parts.path)
    if (parts.hostname or "").rstrip(".") not in X_HOSTS or not match:
        raise Rejected("ambiguous_source")
    return f"https://x.com/i/web/status/{match[1]}{match[2] or ''}"


PEERTUBE_UUID = r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
_PEERTUBE_SHORT = r"[a-km-zA-HJ-NP-Z1-9]{22}"
PEERTUBE_ID = rf"^(?:{_PEERTUBE_SHORT}|{PEERTUBE_UUID})$"


def framatube_url(work: str) -> str:
    """Construct a fixed public work locator without accepting a target URL."""
    if not re.fullmatch(PEERTUBE_ID, work):
        raise Rejected("ambiguous_source")
    return f"https://framatube.org/w/{work}"
