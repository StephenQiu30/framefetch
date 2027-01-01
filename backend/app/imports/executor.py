"""Reassemble a staged upload and verify it before private registration."""

import hashlib
import subprocess
import tempfile
import time
from pathlib import Path

from app.config import limits
from app.imports import service as imports
from app.imports.models import VideoImport
from app.media.contracts import Rejected
from app.media.verification import inspect_import
from app.shared import storage


def _assemble(item: VideoImport, path: Path, deadline: float) -> None:
    with path.open("xb") as target:
        for index, digest in enumerate(item.parts):
            if time.monotonic() >= deadline:
                raise Rejected("expired")
            key = imports.chunk_key(item.id, index)
            chunk = storage.read_chunk(key, imports.PART_BYTES + 1)
            if (
                len(chunk) > imports.PART_BYTES
                or hashlib.sha256(chunk).hexdigest() != digest
            ):
                raise Rejected("object_mismatch")
            target.write(chunk)
        if target.tell() != item.size:
            raise Rejected("object_mismatch")


def execute(item: VideoImport) -> None:
    """A checked upload never mutates an existing download receipt."""
    assert item.event_id is not None
    deadline = time.monotonic() + limits().timeout_seconds
    try:
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "input.mp4"
            _assemble(item, path, deadline)
            media = inspect_import(path, deadline)
            key = imports.file_key(item.id, item.event_id)
            stored = storage.store(path, key)
    except Rejected as exc:
        error = str(exc)
    except storage.StorageError:
        error = "storage_failed"
    except subprocess.TimeoutExpired:
        error = "expired"
    except (
        subprocess.CalledProcessError,
        OSError,
        KeyError,
        ValueError,
        TypeError,
        ArithmeticError,
    ):
        error = "invalid_media"
    else:
        imports.finish(item.id, item.event_id, result={**media, **stored})
        return
    imports.finish(item.id, item.event_id, error=error)
