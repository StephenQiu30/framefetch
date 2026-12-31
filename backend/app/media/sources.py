"""Input and outbound destination checks for the isolated media process."""

import ipaddress
import os
from urllib.parse import urlsplit


def check_url(url: str) -> None:
    """Reject unsafe schemes, credentials, local addresses and custom ports."""
    parts = urlsplit(url)
    if (
        parts.scheme not in {"http", "https"}
        or not parts.hostname
        or parts.username is not None
        or parts.port not in (None, 80, 443)
        or "\\" in url
        or any(c.isspace() for c in url)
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
