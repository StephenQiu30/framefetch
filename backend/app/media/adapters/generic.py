"""Public single videos with independently reported metadata."""

from dataclasses import dataclass

from yt_dlp import YoutubeDL

from app.media.adapters.common import describe, extract
from app.media.contracts import MediaInfo, Rejected


@dataclass
class Generic:
    """Use the public metadata path for sites without extra rules."""

    client: YoutubeDL

    def resolve(self, url: str) -> MediaInfo:
        return describe_public(extract(self.client, url))


def describe_public(info: dict) -> MediaInfo:
    """Require a public work and a duration independent of the transfer."""
    source = info.get("extractor", "").lower()
    identity = str(info.get("id") or "")
    if not info.get("duration"):
        raise Rejected("duration_unverified")
    if not identity or not source:
        raise Rejected("visibility_unverified")
    if info.get("availability") == "public":
        evidence = "public_metadata"
    elif source == "archive.org":
        evidence = "anonymous_catalog"
    else:
        raise Rejected("visibility_unverified")
    return describe(
        info,
        work=f"{source}:{identity}",
        duration=float(info["duration"]),
        duration_source="work_metadata",
        public_evidence=evidence,
    )
