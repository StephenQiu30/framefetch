"""Resolve, transfer and verify media without infrastructure credentials."""

import json
import math
import subprocess
import sys
import time
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, parse_qsl, urlsplit

import yt_dlp
from yt_dlp.networking import Request
from yt_dlp.networking.exceptions import (
    HTTPError,
    RequestError,
    TransportError,
)
from yt_dlp.utils import DownloadError

from app.media import adapters
from app.media.adapters.diagnostics import access_reason
from app.media.contracts import MediaFormat, Rejected
from app.media.poster import poster
from app.media.selection import SelectionRejected, choose, fingerprint
from app.media.sources import check_url, guard
from app.media.verification import verify


def expired(url: str) -> bool:
    """Only trust explicit expiration times, never an HTTP status alone."""
    query = parse_qs(urlsplit(url).query)
    return any(
        value.isascii()
        and value.isdecimal()
        and len(value) == 10
        and int(value) <= time.time()
        for key in ("expires", "expire", "deadline")
        for value in query.get(key, [])
    )


def _same_resource(first: MediaFormat, second: MediaFormat) -> bool:
    """Require more than matching dimensions for a replacement URL."""
    if first is second:
        return True
    first_size = first.get("filesize")
    second_size = second.get("filesize")
    if first_size and second_size and first_size != second_size:
        return False
    # Format labels can be suffixed by the extractor to disambiguate
    # repeated entries. An identical resource may have different labels.
    if (
        first.get("format_id")
        and first.get("format_id") == second.get("format_id")
        and first_size
        and second_size
    ):
        return True

    def identity(track: MediaFormat) -> tuple:
        parts = urlsplit(track.get("url", ""))
        query = [
            (k, v)
            for k, v in parse_qsl(parts.query, keep_blank_values=True)
            if k not in ("expire", "expires", "deadline")
        ]
        return parts.scheme, parts.netloc, parts.path, query

    return identity(first) == identity(second)


def resolve(
    ydl: yt_dlp.YoutubeDL,
    url: str,
    limit: int = 512 * 1024**2,
    selection: str | None = None,
) -> dict:
    """Extract once, then choose a transferable specification."""
    media = adapters.resolve(url, adapters.registry(ydl))
    work, duration, formats = media.work, media.duration, media.formats

    def matches(candidate: list[MediaFormat]) -> bool:
        return fingerprint(work, duration, candidate) == selection

    tracks = choose(formats, limit, matches=matches if selection else None)
    if not tracks:
        raise SelectionRejected(
            "context_changed" if selection else "format_unavailable"
        )
    selection = fingerprint(work, duration, tracks)
    if any(expired(t.get("url", "")) for t in tracks):

        def equivalent(candidate: list[MediaFormat]) -> bool:
            return matches(candidate) and all(
                _same_resource(first, second)
                for first, second in zip(tracks, candidate, strict=True)
            )

        # Bind the stale selection before requesting a task-level refresh
        # when no demonstrably equivalent resource is still live.
        available = [
            f for f in formats if (u := f.get("url")) and not expired(u)
        ]
        tracks = choose(available, limit, matches=equivalent) or tracks
    fields = ("url", "http_headers", "filesize", "height", "width", "fps")
    return {
        "fingerprint": selection,
        "title": media.title if isinstance(media.title, str) else None,
        "duration": duration,
        "tracks": [{k: t.get(k) for k in fields} for t in tracks],
    }


def download(ydl, track: dict, path: Path, limit: int) -> int:
    """Read one progressive HTTP resource without exceeding the shared limit."""
    check_url(track["url"])
    if expired(track["url"]):
        raise Rejected("address_expired")
    request = Request(track["url"], headers=track.get("http_headers") or {})
    with ydl.urlopen(request) as response, path.open("xb") as out:
        if response.status != 200:
            raise Rejected("incomplete")
        length = int(response.headers.get("Content-Length") or 0)
        if max(length, track.get("filesize") or 0) > limit:
            raise Rejected("too_large")
        while chunk := response.read(1024**2):
            if out.tell() + len(chunk) > limit:
                raise Rejected("too_large")
            out.write(chunk)
        if not out.tell() or any(
            n and int(n) != out.tell() for n in (length, track.get("filesize"))
        ):
            raise Rejected("incomplete")
        return out.tell()


def combine(parts: list[Path], path: Path) -> None:
    """Remux independent local tracks, preserving full length and codecs."""
    if len(parts) == 1:
        parts[0].rename(path)
        return
    inputs = []
    for part in parts:
        inputs.extend(
            ["-protocol_whitelist", "file", "-f", "mov", "-i", str(part)]
        )
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-nostdin",
            "-xerror",
            *inputs,
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c",
            "copy",
            "-movflags",
            "+faststart",
            str(path),
        ],
        check=True,
    )


def classify(exc: Exception) -> dict:
    """Translate upstream errors into safe reasons without emitting raw text."""
    # An explicit HTTP outcome takes priority over a platform's text hint.
    cause: Any = (
        exc.__cause__ if isinstance(exc, Rejected) and exc.__cause__ else exc
    )
    if isinstance(cause, DownloadError) and cause.exc_info:
        inner = cause.exc_info[1]
        cause = getattr(inner, "cause", None) or inner
    # An outbound policy rejection stays in force for the next attempt.
    denial = getattr(cause, "cause", None) or cause
    if isinstance(denial, PermissionError) and denial.args == (
        "destination_denied",
    ):
        return {"error": "network_blocked"}
    if isinstance(cause, HTTPError):
        if cause.status == 429:
            delay = cause.response.headers.get("Retry-After", "")
            if delay and not delay.isdecimal():
                try:
                    delay = str(
                        max(
                            0,
                            math.ceil(
                                parsedate_to_datetime(delay).timestamp()
                                - time.time()
                            ),
                        )
                    )
                except (ValueError, TypeError, OverflowError):
                    delay = ""
            if delay.isdecimal() and len(delay) < 8:
                return {
                    "error": "rate_limited",
                    "retryable": True,
                    "delay": int(delay),
                }
            return {"error": "rate_limited"}
        if cause.status >= 500 or cause.status == 408:
            return {"error": "transient", "retryable": True}
        if cause.status == 410:
            return {"error": "content_unavailable"}
    if isinstance(exc, Rejected):
        reason = str(exc)
        if reason == "transient":
            return {"error": reason, "retryable": True}
        if reason != "resolve_failed":
            return {"error": reason}
        if isinstance(cause, HTTPError) and cause.status == 403:
            return {"error": "network_blocked"}
        if isinstance(cause, (TransportError, TimeoutError, ConnectionError)):
            return {"error": "transient", "retryable": True}
        return {"error": reason}
    message = str(exc).lower()
    if reason := access_reason(message):
        return {"error": reason}
    for code, markers in (
        ("runtime_unavailable", ("javascript runtime", "js runtime")),
        ("format_unavailable", ("requested format", "no video formats")),
        (
            "content_unavailable",
            ("video unavailable", "removed", "not available in your country"),
        ),
    ):
        if any(m in message for m in markers):
            return {"error": code}
    if isinstance(cause, HTTPError):
        return {
            "error": "network_blocked"
            if cause.status == 403
            else "content_unavailable"
        }
    if isinstance(cause, (TransportError, TimeoutError, ConnectionError)):
        return {"error": "transient", "retryable": True}
    if isinstance(exc, subprocess.CalledProcessError):
        return {"error": "invalid_media"}
    if isinstance(exc, (PermissionError, ValueError)):
        return {"error": "invalid_source"}
    return {"error": "extractor_broken"}


def process(
    source: str | dict, path: Path, limit: int, selection: str | None = None
) -> dict:
    """Run one bounded operation. The coordinator owns persistence and retries."""
    stage = "resolve" if isinstance(source, str) else "download"
    options: Any = {
        "quiet": True,
        "remote_components": [],
        "no_warnings": True,
        "proxy": "",
        "socket_timeout": 25,
        "cachedir": False,
        "playlistend": 2,
        "extract_flat": "in_playlist",
        "retries": 0,
        "extractor_retries": 0,
        "format": "bestvideo+bestaudio/best",
    }
    try:
        with yt_dlp.YoutubeDL(options) as ydl:
            if isinstance(source, str):
                return resolve(ydl, source, limit, selection)
            parts = []
            for i, track in enumerate(source["tracks"]):
                part = path.with_name(f"input{i}")
                limit -= download(ydl, track, part, limit)
                parts.append(part)
        stage = "merge"
        combine(parts, path)
        stage = "verify"
        result = verify(path, source["duration"])
        video = source["tracks"][0]
        if any(
            video.get(k) and video[k] != result[k] for k in ("width", "height")
        ):
            raise Rejected("context_changed")
        # Extractors may report nominal instead of average frame rates.
        if video.get("fps") and not math.isclose(
            video["fps"], result["fps"], rel_tol=0.05
        ):
            raise Rejected("context_changed")
        result["poster"] = poster(path, result["duration"])
        title = source.get("title")
        if isinstance(title, str) and title.strip() and "://" not in title:
            result["title"] = " ".join(title.split())[:256]
        return {**result, "delivery": "single" if len(parts) == 1 else "merged"}
    except (
        Rejected,
        DownloadError,
        RequestError,
        OSError,
        KeyError,
        ValueError,
        subprocess.CalledProcessError,
    ) as exc:
        failure = classify(exc)
        if failure["error"] == "address_expired":
            failure["retryable"] = True
        elif (
            stage == "download"
            and isinstance(exc, HTTPError)
            and exc.status in (403, 410)
            and expired(exc.response.url)
        ):
            failure = {"error": "address_expired", "retryable": True}
        if (
            isinstance(exc, SelectionRejected)
            or failure["error"] == "format_unavailable"
        ):
            stage = "select"
        return {**failure, "stage": stage}


if __name__ == "__main__":
    sys.addaudithook(guard)
    link, filename, max_bytes, selection = json.load(sys.stdin)
    print(json.dumps(process(link, Path(filename), max_bytes, selection)))
