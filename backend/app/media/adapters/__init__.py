"""Explicit host routing for the current media attempt."""

import math
from urllib.parse import urlsplit

from yt_dlp import YoutubeDL

from app.media.adapters import douyin, peertube
from app.media.adapters.bilibili import Bilibili
from app.media.adapters.generic import Generic
from app.media.adapters.official import OfficialOnly
from app.media.adapters.youtube import YouTube
from app.media.contracts import Adapter, MediaInfo, Rejected
from app.media.social import X_HOSTS
from app.media.sources import check_url


class Registry:
    """Register platform aliases and look them up without network I/O."""

    def __init__(self, generic: Adapter) -> None:
        self.generic = generic
        self.hosts: dict[str, str] = {}
        self.adapters: dict[str, Adapter] = {}

    def register(
        self, platform: str, hosts: tuple[str, ...], adapter: Adapter
    ) -> None:
        """Reject duplicate names and aliases before changing the mapping."""
        platform = platform.lower()
        names = {name.lower().rstrip(".") for name in hosts}
        if (
            not platform
            or platform in self.adapters
            or not names
            or "" in names
            or len(names) != len(hosts)
            or names.intersection(self.hosts)
        ):
            raise ValueError("Duplicate or empty platform registration")
        self.adapters[platform] = adapter
        self.hosts.update(dict.fromkeys(names, platform))

    def match(self, host: str) -> str | None:
        """Look up one normalized hostname, never a substring."""
        return self.hosts.get(host.lower().rstrip("."))


def resolve(url: str, sites: Registry) -> MediaInfo:
    """Choose once and enforce a consistent origin before selection."""
    check_url(url)
    site = sites.match(urlsplit(url).hostname or "")
    adapter = sites.adapters[site] if site else sites.generic
    media = adapter.resolve(url)
    if media.page_host:
        landed = sites.match(media.page_host)
        if landed != site:
            raise Rejected("visibility_unverified")
    if media.platform != site and (site or media.platform in sites.adapters):
        raise Rejected("visibility_unverified")
    if not media.work or not media.platform or not media.public_evidence:
        raise Rejected("visibility_unverified")
    if (
        not media.duration_source
        or not media.duration
        or not math.isfinite(media.duration)
        or media.duration <= 0
    ):
        raise Rejected("duration_unverified")
    return media


def registry(client: YoutubeDL) -> Registry:
    """Share one client across the selected rule and its evidence checks."""
    generic = Generic(client)
    sites = Registry(generic)
    sites.register(
        "bilibili",
        (
            "bilibili.com",
            "www.bilibili.com",
            "m.bilibili.com",
            "b23.tv",
            "player.bilibili.com",
        ),
        Bilibili(client),
    )
    sites.register(
        "youtube",
        ("youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"),
        YouTube(generic),
    )
    sites.register(
        "douyin",
        douyin.HOSTS,
        douyin.Douyin(client),
    )
    sites.register("peertube", peertube.HOSTS, peertube.PeerTube(client))
    sites.register("twitter", X_HOSTS, OfficialOnly())
    sites.register("tco", ("t.co",), OfficialOnly())
    return sites
