"""YouTube single-video aliases and identity checks."""

import re
import subprocess
from dataclasses import dataclass
from urllib.parse import parse_qs, urlsplit

from yt_dlp import YoutubeDL

from app.media.adapters.diagnostics import diagnostics
from app.media.adapters.generic import Generic
from app.media.contracts import MediaInfo, Rejected


def runtime_ready(client: YoutubeDL) -> bool:
    """Check yt-dlp's detected executable and its matching local EJS package."""
    try:
        from yt_dlp.dependencies import yt_dlp_ejs
        from yt_dlp.extractor.youtube.jsc._builtin import vendor
        from yt_dlp_ejs.yt import solver

        runtime = client._js_runtimes.get("deno")
        if not (
            runtime
            and runtime.info
            and runtime.info.supported
            and yt_dlp_ejs
            and yt_dlp_ejs.version == vendor.VERSION
            and solver.core()
            and solver.lib()
        ):
            return False
        # --version succeeds even without a writable cache in a minimal process.
        probe = subprocess.run(
            [
                runtime.info.path,
                "run",
                "--no-config",
                "--no-prompt",
                "--no-remote",
                "--no-npm",
                "--cached-only",
                "-",
            ],
            input=b"console.log(1)",
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=5,
            check=True,
        )
        return probe.stdout.strip() == b"1"
    except (
        ImportError,
        AttributeError,
        OSError,
        ValueError,
        subprocess.SubprocessError,
    ):
        return False


def _warning(message: str) -> str | None:
    if (
        "no supported javascript runtime" in message
        or "no usable challenge solver" in message
    ):
        return "runtime_unavailable"
    return None


def canonical(url: str) -> str:
    """Canonicalize supported aliases without changing opaque addresses."""
    parts = urlsplit(url)
    host = (parts.hostname or "").rstrip(".")
    query = parse_qs(parts.query, keep_blank_values=True)
    if "list" in query or len(query.get("v", [])) > 1:
        raise Rejected("ambiguous_source")
    if host == "youtu.be":
        key = parts.path.strip("/")
    elif parts.path == "/watch":
        key = query.get("v", [""])[0]
    elif parts.path.startswith("/shorts/"):
        key = parts.path.removeprefix("/shorts/").strip("/")
    else:
        return url
    if re.fullmatch(r"[\w-]{11}", key, re.ASCII):
        return "https://www.youtube.com/watch?v=" + key
    return url


@dataclass
class YouTube:
    """Check that the returned video matches the requested watch ID."""

    generic: Generic

    def resolve(self, url: str) -> MediaInfo:
        url = canonical(url)
        client = self.generic.client
        if not runtime_ready(client):
            raise Rejected("runtime_unavailable")
        with diagnostics(client, _warning):
            media = self.generic.resolve(url)
        if media.platform != "youtube":
            raise Rejected("visibility_unverified")
        expected = parse_qs(urlsplit(url).query).get("v")
        if expected and media.work != f"youtube:{expected[0]}":
            raise Rejected("context_changed")
        return media
