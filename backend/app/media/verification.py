"""Inspect MP4s without forwarding application credentials to media tools."""

import hashlib
import json
import math
import os
import subprocess
import time
from fractions import Fraction
from pathlib import Path

from app.media.contracts import Rejected


def _check_boxes(path: Path, deadline: float) -> None:
    """Require an MP4 file type and complete top-level boxes for local imports."""
    size = path.stat().st_size
    required = {b"moov", b"mdat"}
    with path.open("rb") as src:
        while src.tell() < size:
            if time.monotonic() >= deadline:
                raise Rejected("expired")
            offset = src.tell()
            header = src.read(8)
            length = int.from_bytes(header[:4])
            name = header[4:]
            if len(header) != 8:
                raise Rejected("invalid_media")
            if offset == 0:
                brand = src.read(4)
                if (
                    name != b"ftyp"
                    or length < 16
                    or not (
                        brand.startswith((b"iso", b"mp4"))
                        or brand in (b"M4V ", b"avc1", b"dash")
                    )
                ):
                    raise Rejected("invalid_media")
            if length == 1:
                length = int.from_bytes(src.read(8))
            elif length == 0:
                length = size - offset
            if length < src.tell() - offset or offset + length > size:
                raise Rejected("invalid_media")
            if name == b"pssh":
                raise Rejected("content_protected")
            required.discard(name)
            src.seek(offset + length)
    if required:
        raise Rejected("invalid_media")


def verify(path: Path, expected_duration: float) -> dict:
    """Downloads require an independent source duration and an audio track."""
    if (
        type(expected_duration) not in (int, float)
        or not math.isfinite(expected_duration)
        or expected_duration <= 0
    ):
        raise Rejected("duration_unverified")
    return _inspect(path, expected_duration, None)


def inspect_import(path: Path, deadline: float) -> dict:
    """Measure only the supplied file. Never attest to an external source."""
    _check_boxes(path, deadline)
    return _inspect(path, None, deadline)


def _inspect(
    path: Path, expected_duration: float | None, deadline: float | None
) -> dict:
    local = expected_duration is None

    def remaining() -> float | None:
        return None if deadline is None else max(0, deadline - time.monotonic())

    inputs = [
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-f",
        "mov",
        "-enable_drefs",
        "0",
        "-use_absolute_path",
        "0",
        "-i",
        str(path),
    ]
    env = {"PATH": os.environ["PATH"]}
    probe = json.loads(
        subprocess.check_output(
            [
                "ffprobe",
                *inputs,
                "-show_entries",
                (
                    "format=duration:stream=codec_type,codec_tag_string,duration,"
                    "start_time,avg_frame_rate,width,height:stream_disposition=attached_pic"
                ),
                "-of",
                "json",
            ],
            env=env,
            timeout=remaining(),
            stderr=subprocess.DEVNULL,
        )
    )
    tracks = [
        s
        for s in probe["streams"]
        if not s.get("disposition", {}).get("attached_pic")
    ]
    videos = [s for s in tracks if s["codec_type"] == "video"]
    audios = [s for s in tracks if s["codec_type"] == "audio"]
    if not videos or (not local and not audios):
        raise Rejected("missing_track")
    if local and len(videos) != 1:
        raise Rejected("ambiguous_source")
    if any(s.get("codec_tag_string") in ("encv", "enca") for s in tracks):
        raise Rejected("content_protected")
    video = videos[0]
    duration = float(probe["format"]["duration"])
    reference = duration if expected_duration is None else expected_duration
    tolerance = min(2.0, reference * 0.02)
    for actual in (
        duration,
        *(float(t.get("duration", 0)) for t in [video, *audios]),
    ):
        if (
            not math.isfinite(actual)
            or actual <= 0
            or abs(actual - reference) > tolerance
        ):
            raise Rejected("duration_mismatch")
    fps = float(Fraction(video.get("avg_frame_rate", "0")))
    start = float(video.get("start_time", 0))
    offsets = [abs(float(a.get("start_time", 0)) - start) for a in audios]
    if (
        not math.isfinite(fps)
        or fps <= 0
        or not math.isfinite(start)
        or any(not math.isfinite(t) or t > 0.5 for t in offsets)
    ):
        raise Rejected("timeline_mismatch")
    if video["width"] <= 0 or video["height"] <= 0:
        raise Rejected("invalid_media")
    subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-xerror",
            "-abort_on",
            "empty_output_stream",
            *inputs,
            "-map",
            "0:V:0",
            "-map",
            "0:a?",
            "-fps_mode",
            "passthrough",
            "-enc_time_base:v",
            "1:90000",
            "-f",
            "null",
            "-",
        ],
        check=True,
        env=env,
        timeout=remaining(),
        stderr=subprocess.DEVNULL,
    )
    with path.open("rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()
    return {
        "duration": duration,
        "fps": fps,
        **(
            {"audio": bool(audios)}
            if local
            else {"source_duration": expected_duration}
        ),
        "size": path.stat().st_size,
        "sha256": digest,
        "width": video["width"],
        "height": video["height"],
    }
