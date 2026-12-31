"""Pure candidate selection. No site, network or persistence dependencies."""

import hashlib
import json
from collections.abc import Callable, Sequence

from app.media.contracts import MediaFormat, Rejected


class SelectionRejected(Rejected):
    """A local choice failed after obtaining verified metadata."""


def choose(
    formats: Sequence[MediaFormat],
    limit: int,
    *,
    matches: Callable[[list[MediaFormat]], bool] | None = None,
) -> list[MediaFormat]:
    """Apply the bound choice before ranking, including each audio pairing."""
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
        for f in reversed(valid)
        if f.get("vcodec") == "none"
        and f.get("ext") in ("mp4", "m4a")
        and str(f.get("acodec", "")).startswith(("mp4a", "aac"))
    ]
    # Prefer intact audio within the same selection and byte budget.
    audio.sort(key=lambda track: bool(track.get("possibly_damaged")))
    choices = []
    oversized = False
    for index, video in enumerate(valid):
        if video.get("ext") != "mp4" or video.get("vcodec") == "none":
            continue
        split = video.get("acodec") == "none"
        candidates = ([video, a] for a in audio) if split else [[video]]
        for tracks in candidates:
            if matches is not None and not matches(tracks):
                continue
            if sum(t.get("filesize") or 0 for t in tracks) > limit:
                oversized = True
                continue
            rank = (
                not any(t.get("possibly_damaged") for t in tracks),
                video.get("height") or 0,
                round(video.get("fps") or 0),
                not split,
                index,
            )
            choices.append((rank, tracks))
            break
    if not choices and oversized:
        raise SelectionRejected("too_large")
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
    for values, track in zip(spec, tracks, strict=True):
        if role := track.get("audio_role"):
            values.append(role)
    return hashlib.sha256(
        json.dumps([work, duration, spec]).encode()
    ).hexdigest()
