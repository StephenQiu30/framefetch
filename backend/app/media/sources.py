"""Input and outbound destination checks for the isolated media process."""

import ipaddress
import os
import re
from urllib.parse import parse_qsl, unquote, urlsplit

from app.media import social

_PRIVATE_KEYS = frozenset(
    {
        "access_token",
        "api_key",
        "apikey",
        "auth",
        "authorization",
        "cookie",
        "credential",
        "expires",
        "key-pair-id",
        "password",
        "policy",
        "refresh_token",
        "session",
        "sessionid",
        "sig",
        "signature",
        "token",
        "auth_token",
        "oauth_token",
        "session_id",
        "hdnts",
        "hdnea",
        "xsec_token",
    }
)


def submission_url(url: str) -> str:
    """Reject credential-bearing input before persistence, not runtime tracks."""
    check_url(url)
    parts = urlsplit(url)
    # Reject nested destinations before dropping share parameters. Decoding
    # is only for validation, never for rewriting a path or work identity.
    target = url.partition("://")[2]
    for _ in range(3):
        if re.search(
            r"(?:https?|file|ftp|javascript|data|blob|mailto):|[=?&#]//",
            target,
            re.IGNORECASE,
        ):
            raise ValueError("invalid_source")
        decoded = unquote(target)
        if decoded == target:
            break
        target = decoded
    else:
        # A value that still changes after two decoding layers has not
        # passed the destination check in its final form.
        raise ValueError("invalid_source")
    for query in (
        parts.query,
        parts.fragment,
        parts.fragment.partition("?")[2],
    ):
        for key, _ in parse_qsl(query, keep_blank_values=True):
            key = key.strip().lower()
            if (
                "%" in key
                or key in _PRIVATE_KEYS
                or key.startswith(("x-amz-", "x-goog-"))
            ):
                raise ValueError("invalid_source")
    host = (parts.hostname or "").rstrip(".")
    if host in social.YOUTUBE_HOSTS:
        return social.youtube_url(url)
    if host in social.DOUYIN_HOSTS:
        return social.douyin_url(url)
    if host in social.X_HOSTS:
        return social.x_post(url)
    if host == "t.co":
        if not re.fullmatch(r"/[a-zA-Z0-9]+/?", parts.path):
            raise ValueError("invalid_source")
        return "https://t.co" + parts.path
    if host in {"video.twimg.com", "pbs.twimg.com"}:
        raise ValueError("invalid_source")
    return url


def check_url(url: str) -> None:
    """Reject unsafe schemes, credentials, local addresses and custom ports."""
    parts = urlsplit(url)
    if (
        parts.scheme not in {"http", "https"}
        or not parts.hostname
        or parts.username is not None
        or parts.port not in (None, 80, 443)
        or "\\" in url
        or re.search(
            r"[\s\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]",
            url,
        )
        or parts.hostname.rstrip(".") == "localhost"
    ):
        raise ValueError("invalid_source")
    try:
        address = ipaddress.ip_address(parts.hostname)
    except ValueError:
        return
    if not address.is_global or address.is_multicast or address.is_reserved:
        raise ValueError("invalid_source")


def guard(event: str, args: tuple) -> None:
    """Check the connected IP on every Python socket, including redirects."""
    if event != "socket.connect":
        return
    _, address = args
    if not isinstance(address, tuple) or address[1] not in (80, 443):
        raise PermissionError("destination_denied")
    ip = ipaddress.ip_address(address[0])
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    if os.getenv("ALLOW_FAKE_DNS") == "1" and ip in ipaddress.ip_network(
        "198.18.0.0/15"
    ):
        return
    if not ip.is_global or ip.is_multicast or ip.is_reserved:
        raise PermissionError("destination_denied")
