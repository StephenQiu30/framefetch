"""Verify existing API jobs against independent durations without re-submitting."""

import argparse
import hashlib
import json
import os
import subprocess
import tempfile
import time
from pathlib import Path
from uuid import UUID

import httpx


def check(api: httpx.Client, job_id: UUID, duration: float) -> dict:
    """Fetch, compare and decode a real result. Never print the source URL."""
    path = str(job_id)
    deadline = time.monotonic() + 1800
    while True:
        job = api.get(path).raise_for_status().json()
        if job["status"] in ("completed", "failed"):
            break
        if time.monotonic() > deadline:
            raise TimeoutError(job_id)
        time.sleep(2)
    if job["status"] != "completed":
        assert api.get(path + "/file").status_code == 409
        raise RuntimeError(job["error"])
    result = job["result"]
    with tempfile.TemporaryDirectory() as folder:
        video = Path(folder) / "received.mp4"
        digest = hashlib.sha256()
        with (
            api.stream("GET", path + "/file") as response,
            video.open("wb") as out,
        ):
            response.raise_for_status()
            for chunk in response.iter_bytes():
                out.write(chunk)
                digest.update(chunk)
        assert video.stat().st_size == result["size"] > 0
        assert digest.hexdigest() == result["sha256"]
        probe = json.loads(
            subprocess.check_output(
                [
                    "ffprobe",
                    "-v",
                    "error",
                    "-show_format",
                    "-show_streams",
                    "-of",
                    "json",
                    str(video),
                ]
            )
        )
        tracks = {s["codec_type"]: s for s in probe["streams"]}
        for item in [probe["format"], tracks["audio"], tracks["video"]]:
            assert abs(float(item["duration"]) - duration) <= min(
                2.0, 0.02 * duration
            )
        for key in ("width", "height"):
            assert tracks["video"][key] == result[key]
        subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-xerror",
                "-i",
                str(video),
                "-map",
                "0:v:0",
                "-map",
                "0:a:0",
                "-fps_mode",
                "passthrough",
                "-enc_time_base:v",
                "1:90000",
                "-f",
                "null",
                "-",
            ],
            check=True,
        )
        for second in [0, duration / 2, float(probe["format"]["duration"]) - 1]:
            frame = subprocess.check_output(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-ss",
                    str(max(0, second)),
                    "-i",
                    str(video),
                    "-frames:v",
                    "1",
                    "-f",
                    "image2pipe",
                    "-c:v",
                    "png",
                    "-",
                ]
            )
            assert frame.startswith(b"\x89PNG")
        return {
            **job,
            "fps": tracks["video"]["avg_frame_rate"],
            "expected": duration,
        }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("id", type=UUID)
    parser.add_argument("duration", type=float)
    args = parser.parse_args()
    from dotenv import dotenv_values

    env = dotenv_values(Path(__file__).resolve().parents[2] / ".env")
    port = int(os.environ.get("API_PORT") or env["API_PORT"])
    with httpx.Client(
        base_url=f"http://127.0.0.1:{port}/api/downloads/",
        timeout=90,
        trust_env=False,
    ) as client:
        print(json.dumps(check(client, args.id, args.duration)))
