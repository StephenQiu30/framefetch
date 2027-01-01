"""In-memory platform boundary. No network, tool or persistence dependencies."""

from dataclasses import dataclass, field
from typing import Protocol, TypedDict


class Rejected(ValueError):
    """A stable public reason, never an upstream exception message."""


class MediaFormat(TypedDict, total=False):
    """Selection fields and ephemeral transfer inputs for a single resource."""

    url: str
    http_headers: dict[str, str]
    format_id: str
    protocol: str
    ext: str
    vcodec: str
    acodec: str
    width: int
    height: int
    fps: float
    language: str
    audio_role: str
    audio_channels: int
    dynamic_range: str
    filesize: int
    has_drm: bool
    fragments: bool
    possibly_damaged: bool


@dataclass(frozen=True)
class MediaInfo:
    """Verified work identity includes the part identifier where applicable."""

    platform: str
    work: str
    duration: float
    duration_source: str
    public_evidence: str
    formats: tuple[MediaFormat, ...] = field(repr=False)
    page_host: str | None = None
    title: str | None = field(default=None, repr=False)


class Adapter(Protocol):
    """One operation, without retry, selection or storage responsibilities."""

    def resolve(self, url: str) -> MediaInfo: ...
