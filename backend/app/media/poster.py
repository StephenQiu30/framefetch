"""Small previews derived only from verified local MP4s."""

import base64
import subprocess
from pathlib import Path


def poster(path: Path, duration: float) -> str | None:
    """An unavailable preview must not invalidate the verified download."""
    try:
        frame = subprocess.run(
            [
                "ffmpeg",
                "-nostdin",
                "-v",
                "error",
                "-protocol_whitelist",
                "file",
                "-ss",
                str(duration * (0.46 if duration < 60 else 0.38)),
                "-i",
                str(path),
                "-frames:v",
                "1",
                "-vf",
                "scale=640:360:force_original_aspect_ratio=increase,crop=640:360",
                "-q:v",
                "5",
                "-f",
                "image2pipe",
                "-vcodec",
                "mjpeg",
                "pipe:1",
            ],
            capture_output=True,
            check=True,
            timeout=6,
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    if not frame.startswith(b"\xff\xd8") or len(frame) > 96 * 1024:
        return None
    return base64.b64encode(frame).decode("ascii")
