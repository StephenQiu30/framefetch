"""Interpret the existing Douyin challenge signal without retrying."""

from dataclasses import dataclass

from yt_dlp.utils import DownloadError

from app.media.adapters.generic import Generic
from app.media.contracts import MediaInfo, Rejected


@dataclass
class Douyin:
    """Keep the extractor's session hint local to Douyin."""

    generic: Generic

    def resolve(self, url: str) -> MediaInfo:
        try:
            return self.generic.resolve(url)
        except DownloadError as exc:
            if "fresh cookies" in str(exc).lower():
                raise Rejected("challenge") from exc
            raise
