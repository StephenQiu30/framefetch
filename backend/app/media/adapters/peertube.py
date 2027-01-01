"""Published PeerTube works with an explicit full-file download."""

import json
import math
import re
from dataclasses import dataclass
from urllib.parse import urlsplit

from yt_dlp import YoutubeDL

from app.media.contracts import MediaFormat, MediaInfo, Rejected
from app.media.social import PEERTUBE_ID, PEERTUBE_UUID

HOSTS = ("framatube.org",)


def _id(video: dict, key: str) -> int | None:
    field = video.get(key)
    value = field.get("id") if isinstance(field, dict) else None
    return value if type(value) is int else None


def _files(video: dict, origin: str) -> tuple[MediaFormat, ...]:
    """Use only explicit, complete MP4 downloads, never playback manifests."""
    tracks: list[MediaFormat] = []
    download = re.compile(
        rf"/download/(?:web-videos|streaming-playlists/hls/videos)/"
        rf"{video['uuid']}-[0-9]+(?:-fragmented)?\.mp4"
    )
    playlists = video.get("streamingPlaylists")
    groups = [video, *playlists] if isinstance(playlists, list) else [video]
    for group in groups:
        if not isinstance(group, dict) or not isinstance(
            group.get("files"), list
        ):
            continue
        for item in group["files"]:
            if not isinstance(item, dict):
                continue
            url = item.get("fileDownloadUrl")
            fps = item.get("fps")
            if (
                not isinstance(url, str)
                or not url.startswith(origin + "/download/")
                or not download.fullmatch(urlsplit(url).path)
                or not isinstance(fps, (float, int))
                or isinstance(fps, bool)
                or not math.isfinite(fps)
                or fps <= 0
                or item.get("hasVideo") is not True
                or item.get("hasAudio") is not True
                or any(
                    type(item.get(key)) is not int or item[key] <= 0
                    for key in ("size", "width", "height")
                )
            ):
                continue
            tracks.append(
                MediaFormat(
                    url=url,
                    protocol="https",
                    ext="mp4",
                    width=item["width"],
                    height=item["height"],
                    filesize=item["size"],
                    fps=float(fps),
                )
            )
    return tuple(tracks)


@dataclass
class PeerTube:
    """Bind each download to the local instance's own public video record."""

    client: YoutubeDL

    def resolve(self, url: str) -> MediaInfo:
        entry = urlsplit(url)
        host = (entry.hostname or "").rstrip(".")
        match = re.fullmatch(r"/(?:w|videos/watch)/([^/]+)/?", entry.path)
        if (
            not match
            or host not in HOSTS
            or not re.fullmatch(PEERTUBE_ID, match[1])
        ):
            raise Rejected("ambiguous_source")
        origin = f"https://{host}"
        endpoint = f"{origin}/api/v1/videos/{match[1]}"
        with self.client.urlopen(endpoint) as response:
            if response.url != endpoint:
                raise Rejected("context_changed")
            video = json.load(response)
        if not isinstance(video, dict):
            raise Rejected("resolve_failed")
        uid = video.get("uuid")
        expected = (
            uid
            if re.fullmatch(PEERTUBE_UUID, match[1])
            else video.get("shortUUID")
        )
        if (
            not isinstance(uid, str)
            or not re.fullmatch(PEERTUBE_UUID, uid)
            or match[1] != expected
            or video.get("url") != f"{origin}/videos/watch/{uid}"
        ):
            raise Rejected("context_changed")
        if video.get("isLive") or video.get("blacklisted"):
            raise Rejected("content_unavailable")
        privacy = _id(video, "privacy")
        if (
            video.get("downloadEnabled") is False
            or privacy not in (None, 1)
            or video.get("isPasswordProtected")
        ):
            raise Rejected("content_protected")
        if (
            video.get("isLocal") is not True
            or video.get("isLive") is not False
            or video.get("downloadEnabled") is not True
            or privacy != 1
            or _id(video, "state") != 1
            # Attribution, ShareAlike, CC0, or no known copyright restrictions.
            or _id(video, "licence") not in (1, 2, 7, 8)
        ):
            raise Rejected("visibility_unverified")
        duration = video.get("duration")
        if type(duration) is not int or duration <= 0:
            raise Rejected("duration_unverified")
        return MediaInfo(
            platform="peertube",
            title=video.get("name"),
            work=f"peertube:{host}:{uid}",
            duration=duration,
            duration_source="video_record",
            public_evidence="public_licensed_download",
            formats=_files(video, origin),
            page_host=host,
        )
