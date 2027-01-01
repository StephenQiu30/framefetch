"""Coordinate a single download attempt inside an isolated media subprocess."""

import json
import logging
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any
from uuid import UUID

from app.config import limits
from app.downloads import service as downloads
from app.shared import storage

logger = logging.getLogger(__name__)


def execute(
    job_id: UUID, event_id: UUID, url: str, selection: str | None = None
) -> None:
    """Keep temporary URLs, media bytes and tools out of the task module."""
    settings = limits()
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "video.mp4"
        deadline = time.monotonic() + settings.timeout_seconds
        source: str | dict[str, Any] = url
        media: dict[str, Any] | None = None
        for stage in ("resolve", "download", "review"):
            try:
                child = subprocess.run(
                    [sys.executable, "-m", "app.media.pipeline"],
                    input=json.dumps(
                        [source, str(path), settings.max_bytes, selection]
                    ),
                    text=True,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.DEVNULL,
                    env={
                        "PATH": os.environ["PATH"],
                        "XDG_CACHE_HOME": folder,
                        "ALLOW_FAKE_DNS": str(int(settings.allow_fake_dns)),
                    },
                    timeout=max(0.0, deadline - time.monotonic()),
                    check=True,
                )
                evidence = json.loads(child.stdout)
            except subprocess.TimeoutExpired:
                logger.warning("Media subprocess timed out at stage=%s", stage)
                downloads.finish(
                    job_id,
                    event_id,
                    error="media_interrupted",
                    retryable=True,
                    stage=stage,
                )
                return
            except subprocess.CalledProcessError as exc:
                logger.warning(
                    "Media subprocess exited with code=%s at stage=%s",
                    exc.returncode,
                    stage,
                )
                downloads.finish(
                    job_id,
                    event_id,
                    error="media_interrupted",
                    retryable=True,
                    stage=stage,
                )
                return
            except (subprocess.SubprocessError, ValueError, OSError) as exc:
                logger.warning(
                    "Media subprocess failed (%s) at stage=%s",
                    type(exc).__name__,
                    stage,
                )
                downloads.finish(
                    job_id,
                    event_id,
                    error="media_interrupted",
                    retryable=True,
                    stage=stage,
                )
                return
            if "error" in evidence:
                downloads.finish(job_id, event_id, **evidence)
                return
            if stage == "download":
                media = evidence
                review = downloads.review_required(job_id, event_id)
                if review is None:
                    return
                if not review:
                    break
                # Resolve the same public work again to detect a withdrawn
                # download grant or changed selection before registration.
                source = url
            else:
                if not downloads.bind(
                    job_id, event_id, evidence["fingerprint"]
                ):
                    return
                selection = evidence["fingerprint"]
                source = evidence
        if media is None:
            downloads.finish(
                job_id,
                event_id,
                error="media_interrupted",
                retryable=True,
                stage="download",
            )
            return
        try:
            receipt = storage.store(path, f"videos/{job_id}/{event_id}.mp4")
        except storage.StorageError:
            downloads.finish(
                job_id,
                event_id,
                error="storage_failed",
                retryable=True,
                stage="storage",
            )
            return
        downloads.finish(job_id, event_id, result={**media, **receipt})
