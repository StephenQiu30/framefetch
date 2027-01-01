"""Translate extractor diagnostics in memory, never log provider text."""

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Any

from yt_dlp import YoutubeDL
from yt_dlp.utils import DownloadError

from app.media.contracts import Rejected


def access_reason(message: str) -> str | None:
    """Only explicit restrictions justify asking for user interaction."""
    for reason, markers in (
        (
            "content_protected",
            ("drm", "supporter-only", "members-only", "private video"),
        ),
        (
            "challenge",
            ("not a bot", "captcha", "verify you", "verification required"),
        ),
        ("login_required", ("login required", "sign in to", "need to log in")),
    ):
        if any(marker in message for marker in markers):
            return reason
    return None


class Signals:
    """yt-dlp logger that retains only the first actionable warning code."""

    def __init__(self, classify: Callable[[str], str | None]) -> None:
        self.reason: str | None = None
        self.classify = classify

    def warning(self, message: str) -> None:
        self.reason = self.reason or self.classify(message.lower())

    def debug(self, message: str) -> None:
        """Discard debug messages including signed links."""

    def error(self, message: str) -> None:
        """DownloadError is classified at the extraction boundary."""


@contextmanager
def diagnostics(
    client: YoutubeDL, classify: Callable[[str], str | None]
) -> Iterator[None]:
    """Restore the original logger after one extraction, including failures."""
    log = Signals(classify)
    params: Any = client.params
    previous = params.get("logger")
    params["logger"] = log
    try:
        yield
    except DownloadError as exc:
        message = str(exc).lower()
        reason = access_reason(message) or log.reason or classify(message)
        if reason:
            raise Rejected(reason) from exc
        raise
    finally:
        params["logger"] = previous
