"""Single-file media pipeline executed without infrastructure credentials."""

import hashlib
import json
import math
import subprocess
import sys
from pathlib import Path

import yt_dlp
from yt_dlp.networking import Request

from app.sources import check_url, guard


class Rejected(ValueError):
    """A permanent rejection with a public reason code."""


def resolve(ydl: yt_dlp.YoutubeDL, url: str) -> dict:
    """Require public metadata independent of probing the downloaded file."""
    check_url(url)
    info = ydl.extract_info(url, download=False)
    if (
        not info
        or info.get("entries") is not None
        or info.get("is_live")
        or info.get("has_drm")
    ):
        raise Rejected("unsupported_source")
    if info.get("availability") not in (None, "public"):
        raise Rejected("restricted")
    if not info.get("duration"):
        raise Rejected("duration_unverified")
    if (
        info.get("availability") != "public"
        and info.get("extractor") != "archive.org"
    ):
        raise Rejected("visibility_unverified")
    if (
        info.get("protocol") not in ("http", "https")
        or info.get("ext") != "mp4"
    ):
        raise Rejected("unsupported_format")
    check_url(info["url"])
    return info


def download(ydl: yt_dlp.YoutubeDL, info: dict, path: Path, limit: int) -> None:
    """Stream exactly one selected resource within the configured limit."""
    if (info.get("filesize") or 0) > limit:
        raise Rejected("too_large")
    request = Request(info["url"], headers=info.get("http_headers", {}))
    with ydl.urlopen(request) as response, path.open("xb") as dest:
        length = response.headers.get("Content-Length")
        while chunk := response.read(1024**2):
            if dest.tell() + len(chunk) > limit:
                raise Rejected("too_large")
            dest.write(chunk)
        for expected in (length, info.get("filesize")):
            if expected and int(expected) != dest.tell():
                raise Rejected("incomplete")


def verify(path: Path, expected_duration: float) -> dict:
    """Check both tracks, container, duration and full decode before hashing."""
    inputs = [
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-f",
        "mov",
        "-i",
        str(path),
    ]
    probe = json.loads(
        subprocess.check_output(
            ["ffprobe", *inputs, "-show_streams", "-show_format", "-of", "json"]
        )
    )
    tracks = {
        s["codec_type"]: s
        for s in probe["streams"]
        if not s.get("disposition", {}).get("attached_pic")
    }
    if not {"audio", "video"} <= tracks.keys():
        raise Rejected("missing_track")
    duration = float(probe["format"]["duration"])
    tolerance = min(2.0, expected_duration * 0.02)
    for actual in (
        duration,
        float(tracks["audio"].get("duration", 0)),
        float(tracks["video"].get("duration", 0)),
    ):
        if (
            not math.isfinite(actual)
            or actual <= 0
            or abs(actual - expected_duration) > tolerance
        ):
            raise Rejected("duration_mismatch")
    subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-xerror",
            *inputs,
            "-map",
            "0:v:0",
            "-map",
            "0:a:0",
            "-f",
            "null",
            "-",
        ],
        check=True,
    )
    with path.open("rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()
    return {
        "duration": duration,
        "source_duration": expected_duration,
        "size": path.stat().st_size,
        "sha256": digest,
        "width": tracks["video"]["width"],
        "height": tracks["video"]["height"],
    }


def process(url: str, path: Path, limit: int) -> dict:
    """Return only safe measurements and failure codes to the parent."""
    options = {
        "quiet": True,
        "no_warnings": True,
        "proxy": "",
        "socket_timeout": 15,
        "cachedir": False,
        "playlistend": 2,
        "extract_flat": "in_playlist",
        "format": "best[ext=mp4][protocol=https]/best[ext=mp4][protocol=http]",
    }
    try:
        with yt_dlp.YoutubeDL(options) as ydl:
            info = resolve(ydl, url)
            download(ydl, info, path, limit)
        return verify(path, float(info["duration"]))
    except Rejected as exc:
        return {"error": str(exc)}
    except subprocess.CalledProcessError:
        return {"error": "invalid_media"}
    except (ValueError, KeyError, PermissionError):
        return {"error": "invalid_source"}
    except yt_dlp.utils.DownloadError as exc:
        cause = exc.exc_info[1] if exc.exc_info else None
        return {
            "error": "resolve_failed",
            "retryable": isinstance(
                getattr(cause, "cause", None),
                yt_dlp.networking.exceptions.TransportError,
            ),
        }
    except OSError:
        return {"error": "transfer_failed", "retryable": True}


if __name__ == "__main__":
    sys.addaudithook(guard)
    link, filename, max_bytes = json.load(sys.stdin)
    print(json.dumps(process(link, Path(filename), max_bytes)))
