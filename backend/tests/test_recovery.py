"""Offline site-specific regressions using the installed yt-dlp API."""

from pathlib import Path
from unittest.mock import Mock

import pytest
from yt_dlp import YoutubeDL
from yt_dlp.networking.exceptions import TransportError
from yt_dlp.utils import DownloadError

from app.media import pipeline
from app.media.adapters import douyin, youtube
from app.media.adapters.douyin import DouyinIE
from app.media.contracts import Rejected

DOUYIN = "https://www.douyin.com/video/123"
YOUTUBE = "https://www.youtube.com/watch?v=YE7VzlLtp-4"


def attempt(url: str) -> dict:
    return pipeline.process(url, Path("unused"), 1024)


def test_destination_rejection_is_not_a_transient_network_error():
    blocked = TransportError(cause=PermissionError("destination_denied"))
    assert pipeline.classify(blocked) == {"error": "network_blocked"}
    wrapped = Rejected("resolve_failed")
    wrapped.__cause__ = blocked
    assert pipeline.classify(wrapped) == {"error": "network_blocked"}
    assert pipeline.classify(TransportError(cause=TimeoutError())) == {
        "error": "transient",
        "retryable": True,
    }


@pytest.mark.parametrize(
    "warning,expected",
    [
        ("HTTP Error 403: Forbidden", "network_blocked"),
        ("HTTP Error 429: Too Many Requests", "rate_limited"),
        ("HTTP Error 503", "transient"),
        ("The operation timed out", "transient"),
        ("HTTP Error 410", "content_unavailable"),
        ("Captcha required", "challenge"),
        ("Login required", "login_required"),
        ("No JSON object", "resolve_failed"),
        ("", "resolve_failed"),
    ],
)
def test_detail_signal_survives_cookie_hint(
    monkeypatch, caplog, capsys, warning, expected
):
    calls = []

    def detail(self, *args, **kwargs):
        calls.append(True)
        if warning:
            self.report_warning(
                "Failed to download web detail JSON: "
                + warning
                + " token=sentinel"
            )

    monkeypatch.setattr(DouyinIE, "_download_json", detail)
    result = attempt(DOUYIN)
    assert result["stage"] == "resolve"
    assert result["error"] == expected
    assert bool(result.get("retryable")) == (expected == "transient")
    assert len(calls) == 1
    assert (
        "sentinel" not in repr(result) + repr(capsys.readouterr()) + caplog.text
    )


@pytest.fixture
def detail():
    return {
        "aweme_id": "123",
        "desc": "Public clip",
        "status": {"private_status": 0},
        "video_control": {"allow_download": True},
        "video": {
            "duration": 30500,
            "width": 640,
            "height": 360,
            "play_addr": {
                "url_list": ["https://example.org/playback.mp4"],
                "width": 1920,
                "height": 1080,
            },
            "download_addr": {
                "url_list": ["https://example.org/video.mp4"],
                "width": 640,
                "height": 360,
            },
        },
        "music": {"duration": 9},
    }


def test_video_length_is_not_music_length(monkeypatch, detail):
    get = Mock(return_value={"aweme_detail": detail})
    monkeypatch.setattr(DouyinIE, "_download_json", get)
    data = attempt(DOUYIN)
    assert data["duration"] == 30.5 and len(data["tracks"]) == 1
    assert data["tracks"][0]["url"] == "https://example.org/video.mp4"
    get.assert_called_once()


@pytest.mark.parametrize(
    "changes,reason",
    [
        ({"aweme_id": "456"}, "context_changed"),
        ({"aweme_id": None}, "resolve_failed"),
        ({"status": {"private_status": False}}, "visibility_unverified"),
        ({"video_control": ["unknown"]}, "resolve_failed"),
        ({"video": "changed"}, "resolve_failed"),
        ({"video": {}}, "duration_unverified"),
        ({"video": {"duration": 0}}, "duration_unverified"),
        (
            {
                "video": {
                    "duration": 1000,
                    "download_addr": {"url_list": "invalid"},
                }
            },
            "visibility_unverified",
        ),
        (
            {"video": {"duration": 1000, "is_preview": True}},
            "content_protected",
        ),
        ({"video_control": {"allow_download": False}}, "content_protected"),
        ({"status": {"private_status": 1}}, "content_protected"),
        ({"status": {}}, "visibility_unverified"),
        ({"images": [{}]}, "ambiguous_source"),
        ({"live_room": {"id": 1}}, "content_unavailable"),
    ],
)
def test_unverified_detail_does_not_produce_tracks(
    monkeypatch, detail, changes, reason
):
    monkeypatch.setattr(
        DouyinIE,
        "_download_json",
        Mock(return_value={"aweme_detail": {**detail, **changes}}),
    )
    assert attempt(DOUYIN) == {"stage": "resolve", "error": reason}


def test_shortlink_must_resolve_to_the_same_public_work(monkeypatch):
    monkeypatch.setattr(douyin, "_redirect", lambda _: DOUYIN)
    client = Mock(params={})
    client.extract_info.return_value = {
        "id": "123",
        "extractor": "douyin",
        "webpage_url": DOUYIN,
        "original_video_seconds": 30.5,
        "formats": [
            {
                "ext": "mp4",
                "url": "https://example.org/file",
                "protocol": "https",
                "acodec": "aac",
                "vcodec": "avc1",
            }
        ],
    }
    short = "https://v.douyin.com/example/"
    assert pipeline.resolve(client, short) == pipeline.resolve(client, DOUYIN)
    for page in (
        "https://www.douyin.com/",
        DOUYIN + "4",
        "http://127.0.0.1/video/123",
    ):
        client.extract_info.return_value["webpage_url"] = page
        with pytest.raises(ValueError):
            pipeline.resolve(client, short)


def test_youtube_missing_runtime_fails_locally(monkeypatch):
    client = Mock(params={})
    monkeypatch.setattr(youtube, "runtime_ready", lambda _: False)
    with pytest.raises(Rejected, match="runtime_unavailable"):
        pipeline.resolve(client, YOUTUBE)
    client.extract_info.assert_not_called()
    client.extract_info.return_value = {"entries": []}
    with pytest.raises(Rejected, match="ambiguous_source"):
        pipeline.resolve(client, "https://example.org")
    client.extract_info.assert_called_once()


@pytest.mark.parametrize(
    "message,reason",
    [
        ("Sign in to confirm you’re not a bot", "challenge"),
        ("Sign in to view this video", "login_required"),
        ("This video is members-only", "content_protected"),
        ("Requested format is not available", "format_unavailable"),
    ],
)
def test_explicit_youtube_signals(monkeypatch, message, reason):
    monkeypatch.setattr(youtube, "runtime_ready", lambda _: True)
    request = Mock(side_effect=DownloadError(message + " token=sentinel"))
    monkeypatch.setattr(YoutubeDL, "extract_info", request)
    data = attempt(YOUTUBE)
    assert data == {
        "stage": "select" if reason == "format_unavailable" else "resolve",
        "error": reason,
    }
    request.assert_called_once()


def test_youtube_only_fragments_and_conflicting_ids(monkeypatch):
    monkeypatch.setattr(youtube, "runtime_ready", lambda _: True)
    info = {
        "id": "YE7VzlLtp-4",
        "extractor": "youtube",
        "availability": "public",
        "duration": 15,
        "formats": [
            {
                "url": "https://example.org/stream",
                "protocol": "m3u8_native",
                "ext": "mp4",
            }
        ],
    }
    monkeypatch.setattr(YoutubeDL, "extract_info", Mock(return_value=info))
    assert attempt(YOUTUBE) == {
        "stage": "select",
        "error": "format_unavailable",
    }
    info["id"] = "another"
    assert attempt(YOUTUBE) == {"stage": "resolve", "error": "context_changed"}


def test_diagnostic_is_scoped_to_one_attempt():
    """An unrelated warning must not turn into a detail refusal."""
    original = Mock()
    client = Mock(params={"logger": original})

    def extract(url, download):
        log = client.params["logger"]
        log.warning("Thumbnail: HTTP Error 403")
        log.warning("Failed to download web detail JSON: HTTP Error 503")
        log.warning("Failed to download web detail JSON: HTTP Error 403")
        raise DownloadError("Fresh cookies needed")

    client.extract_info.side_effect = extract
    with pytest.raises(Rejected, match="transient"):
        pipeline.resolve(client, DOUYIN)
    assert client.params["logger"] is original
    client.extract_info.side_effect = DownloadError("Fresh cookies needed")
    with pytest.raises(Rejected, match="resolve_failed"):
        pipeline.resolve(client, DOUYIN)
    assert client.params["logger"] is original


def test_youtube_explicit_challenge_overrides_runtime_warning(monkeypatch):
    monkeypatch.setattr(youtube, "runtime_ready", lambda _: True)

    def extract(self, *args, **kwargs):
        assert not self.params["remote_components"]
        self.report_warning("No supported JavaScript runtime")
        raise DownloadError("Sign in to confirm you're not a bot")

    monkeypatch.setattr(YoutubeDL, "extract_info", extract)
    assert attempt(YOUTUBE) == {"stage": "resolve", "error": "challenge"}
