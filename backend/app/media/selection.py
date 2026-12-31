"""Pure candidate selection. No site, network or persistence dependencies."""

import hashlib
import json
from collections.abc import Sequence

from app.media.contracts import MediaFormat


def choose(formats: Sequence[MediaFormat], limit: int) -> list[MediaFormat]:
    """Choose the best compatible HTTP track set in extractor quality order."""
    valid = [
        f
        for f in formats
        if f.get("protocol") in ("https", "http")
        and f.get("url")
        and not f.get("has_drm")
        and not f.get("fragments")
    ]
    audio = [
        f
        for f in valid
        if f.get("vcodec") == "none"
        and f.get("ext") in ("mp4", "m4a")
        and str(f.get("acodec", "")).startswith(("mp4a", "aac"))
    ]
    choices = []
    for index, video in enumerate(valid):
        if video.get("ext") != "mp4" or video.get("vcodec") == "none":
            continue
        split = video.get("acodec") == "none"
        candidates = (
            ([video, a] for a in reversed(audio)) if split else [[video]]
        )
        for tracks in candidates:
            if sum(t.get("filesize") or 0 for t in tracks) > limit:
                continue
            rank = (
                video.get("height") or 0,
                round(video.get("fps") or 0),
                not split,
                index,
            )
            choices.append((rank, tracks))
            break
    return max(choices, key=lambda entry: entry[0])[1] if choices else []


def fingerprint(work: str, duration: float, tracks: list[MediaFormat]) -> str:
    """Bind retries to the same work and technical specification, never URLs."""
    fields = (
        "width",
        "height",
        "fps",
        "vcodec",
        "acodec",
        "language",
        "ext",
        "dynamic_range",
        "audio_channels",
    )
    spec = [[f.get(k) for k in fields] for f in tracks]
    return hashlib.sha256(
        json.dumps([work, duration, spec]).encode()
    ).hexdigest()
