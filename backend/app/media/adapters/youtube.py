"""YouTube single-video aliases and identity checks."""

import subprocess
from dataclasses import dataclass
from typing import Any, cast

from yt_dlp import YoutubeDL
from yt_dlp.extractor.youtube import YoutubeIE as UpstreamYoutubeIE

from app.media.adapters.common import extract
from app.media.adapters.diagnostics import access_reason, diagnostics
from app.media.adapters.generic import describe_public
from app.media.contracts import MediaInfo, Rejected
from app.media.social import youtube_url


class YoutubeIE(UpstreamYoutubeIE):
    """Apply player restrictions before yt-dlp combines the returned streams."""

    def _initial_extract(self, *args, **kwargs) -> tuple:
        result = super()._initial_extract(*args, **kwargs)
        *_, players, _ = result
        login_required = False
        playable = False
        for player in players:
            policy = player.get("playabilityStatus") or {}
            if not isinstance(policy, dict):
                raise Rejected("resolve_failed")
            status = policy.get("status")
            screen = policy.get("errorScreen") or {}
            if not isinstance(screen, dict):
                raise Rejected("resolve_failed")
            message = self._get_text(
                screen, ("playerErrorMessageRenderer", "reason")
            )
            reason = f"{policy.get('reason') or ''} {message or ''}".lower()
            if (
                status in ("AGE_CHECK_REQUIRED", "AGE_VERIFICATION_REQUIRED")
                or self._is_agegated(player)
                or "verify your age" in reason
                or "playerLegacyDesktopYpcTrailerRenderer" in screen
            ):
                raise Rejected("content_protected")
            if "playerCaptchaViewModel" in screen:
                raise Rejected("challenge")
            if restriction := access_reason(reason):
                raise Rejected(restriction)
            if status == "OK":
                playable = True
                continue
            if status == "LOGIN_REQUIRED":
                # A generic client warning may coexist with a public player.
                # A specific account requirement must stop the whole attempt.
                if not self._is_gated_community(player):
                    raise Rejected("login_required")
                login_required = True
            # Failed players may still carry partial streams. Keep the error
            # and metadata so the extractor can explain an all-failed result.
            player.pop("streamingData", None)
        if login_required and not playable:
            raise Rejected("login_required")
        return result


def runtime_ready(client: YoutubeDL) -> bool:
    """Check yt-dlp's detected executable and its matching local EJS package."""
    try:
        from yt_dlp.dependencies import yt_dlp_ejs
        from yt_dlp.extractor.youtube.jsc._builtin import vendor
        from yt_dlp_ejs.yt import (  # pyright: ignore[reportMissingImports]
            solver,
        )

        runtime = getattr(client, "_js_runtimes", {}).get("deno")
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
    if "rate-limited by youtube" in message or "too many requests" in message:
        return "rate_limited"
    if (
        "no supported javascript runtime" in message
        or "no usable challenge solver" in message
    ):
        return "runtime_unavailable"
    return None


def _original_audio(formats: list[dict]) -> list[dict]:
    """Keep video-only formats and the source soundtrack when identifiable."""
    # yt-dlp's YouTube extractor ranks original language above the default
    # (which can be a translation). Never choose a dub by list position.
    audio = [f for f in formats if f.get("acodec") != "none"]
    originals = [f for f in audio if f.get("language_preference") == 10]
    eligible = originals or audio
    if (
        len({f.get("language") for f in eligible}) > 1
        or len({f.get("language_preference") for f in eligible}) > 1
        or any(
            f.get("language_preference") == -10
            or "dubbed" in str(f.get("format_note", "")).lower()
            for f in eligible
        )
    ):
        raise Rejected("ambiguous_source")
    if originals:
        return [
            f if f.get("acodec") == "none" else dict(f, audio_role="original")
            for f in formats
            if f.get("acodec") == "none" or f.get("language_preference") == 10
        ]
    return formats


@dataclass
class YouTube:
    """Check that the returned video matches the requested watch ID."""

    client: YoutubeDL

    def resolve(self, url: str) -> MediaInfo:
        url = youtube_url(url)
        client = self.client
        if not runtime_ready(client):
            raise Rejected("runtime_unavailable")
        cast(Any, client).add_info_extractor(YoutubeIE())
        with diagnostics(client, _warning):
            info = extract(client, url)
        if info.get("extractor", "").lower() != "youtube":
            raise Rejected("visibility_unverified")
        if str(info.get("id")) != url.partition("?v=")[2]:
            raise Rejected("context_changed")
        if info.get("formats"):
            formats = _original_audio(info["formats"])
            # yt-dlp demotes streams much shorter than the work. Keep that
            # signal when the local selector reorders by height and frame rate.
            for item in formats:
                if item.get("preference") == -10 and "DAMAGED" in str(
                    item.get("format_note", "")
                ).split(", "):
                    item["possibly_damaged"] = True
            info = {**info, "formats": formats}
        return describe_public(info)
