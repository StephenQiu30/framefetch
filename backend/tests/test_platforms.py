"""Independent source and stream policy regression cases."""

import io
from types import SimpleNamespace

import pytest
from yt_dlp import YoutubeDL
from yt_dlp.networking import Response
from yt_dlp.networking.exceptions import HTTPError
from yt_dlp.utils import DownloadError

from app.media import pipeline as media
from app.media import selection
from app.media.adapters import bilibili, youtube
from app.media.social import youtube_url

BV = "BV1Nx411v76c"
VIDEO = {
    "ext": "mp4",
    "protocol": "https",
    "height": 1080,
    "vcodec": "avc1",
    "acodec": "none",
    "url": "https://example.org/v",
}
AUDIO = {
    "ext": "m4a",
    "protocol": "https",
    "vcodec": "none",
    "acodec": "mp4a.40.2",
    "url": "https://example.org/a",
}


def test_shared_entries():
    assert (
        bilibili.canonical(f"https://m.bilibili.com/video/{BV}?share=1&p=2")
        == f"https://www.bilibili.com/video/{BV}/?p=2"
    )
    assert youtube_url("https://youtu.be/YE7VzlLtp-4?si=x") == youtube_url(
        "https://www.youtube.com/shorts/YE7VzlLtp-4"
    )
    other = "https://www.douyin.com/video/123?utm_source=x"

    def reject(url, download):
        assert url == "https://www.douyin.com/video/123" and not download
        raise DownloadError("Fresh cookies needed")

    with pytest.raises(media.Rejected, match="resolve_failed"):
        media.resolve(
            SimpleNamespace(
                extract_info=reject,
                params={},
                add_info_extractor=lambda _: None,
            ),
            other,
        )


@pytest.mark.parametrize("query", ["p=1&p=2", "p=0", "p=bad"])
def test_ambiguous_episode(query):
    with pytest.raises(media.Rejected, match="ambiguous"):
        bilibili.canonical(f"https://www.bilibili.com/video/{BV}?{query}")


def test_episode_identity_and_duration():
    data = {
        "bvid": BV,
        "state": 0,
        "videos": 2,
        "rights": {"download": 1, "pay": 0, "ugc_pay": 0, "ugc_pay_preview": 0},
        "pages": [
            {"page": 1, "cid": 1, "duration": 10},
            {"page": 2, "cid": 4, "duration": 30},
        ],
    }
    assert bilibili.bilibili_facts(data, BV, 2) == (BV + ":4", 30)
    for page in (None, 3):
        with pytest.raises(media.Rejected):
            bilibili.bilibili_facts(data, BV, page)
    for key in ("pay", "ugc_pay", "ugc_pay_preview", "arc_pay"):
        with pytest.raises(media.Rejected, match="content_protected"):
            bilibili.bilibili_facts(
                {**data, "rights": {**data["rights"], key: 1}}, BV, 2
            )
    with pytest.raises(media.Rejected, match="context_changed"):
        bilibili.bilibili_facts(data, "other", 2)


def test_selection():
    single = {**VIDEO, "acodec": "aac"}
    assert selection.choose([AUDIO, VIDEO], 100) == [VIDEO, AUDIO]
    assert selection.choose([single, AUDIO, VIDEO], 100) == [single]
    assert selection.choose([dict(single, height=720), AUDIO, VIDEO], 100) == [
        VIDEO,
        AUDIO,
    ]
    with pytest.raises(media.Rejected, match="too_large"):
        selection.choose(
            [dict(AUDIO, filesize=70), dict(VIDEO, filesize=50)], 100
        )
    for changes in (
        {"has_drm": True},
        {"protocol": "m3u8_native"},
        {"fragments": [{}]},
    ):
        assert not selection.choose([VIDEO, {**AUDIO, **changes}], 100)


def test_context_excludes_transient_url():
    def digest(work, track):
        return selection.fingerprint(work, 30, [track, AUDIO])

    first = digest("a", VIDEO)
    assert digest("a", dict(VIDEO, url="other")) == first
    assert digest("b", VIDEO) != first
    assert digest("a", dict(VIDEO, height=720)) != first


@pytest.mark.parametrize(
    "status,code",
    [(403, "network_blocked"), (429, "rate_limited"), (503, "transient")],
)
def test_http_policy(status, code):
    response = Response(
        io.BytesIO(),
        "https://example.org?token=secret",
        {"Retry-After": "5"},
        status,
    )
    failure = media.classify(HTTPError(response))
    assert failure["error"] == code and "secret" not in str(failure)
    assert bool(failure.get("retryable")) == (status != 403)
    if status == 429:
        assert failure["delay"] == 5


def test_no_raw_upstream_messages():
    assert media.classify(
        Exception("Sign in to confirm you’re not a bot token=secret")
    ) == {"error": "challenge"}


def test_audio_video_length_mismatch(monkeypatch, tmp_path):
    monkeypatch.setattr(
        media.subprocess,
        "check_output",
        lambda *_a, **_k: (
            b'{"format":{"duration":"30"},"streams":[{"codec_type":"audio","duration":"18"},{"codec_type":"video","duration":"30"}]}'
        ),
    )
    with pytest.raises(media.Rejected, match="duration_mismatch"):
        media.verify(tmp_path / "test.mp4", 30)


def test_missing_public_evidence():
    with pytest.raises(media.Rejected, match="visibility_unverified"):
        media.resolve(
            SimpleNamespace(
                extract_info=lambda *_a, **_k: {
                    "duration": 20,
                    "extractor": "douyin",
                    "id": "example",
                }
            ),
            "https://example.org",
        )


def test_expired_url_requires_same_spec(tmp_path):
    fresh = dict(VIDEO, acodec="aac", format_id="same-file", filesize=80)
    old = dict(fresh, url="https://example.org/file?expire=1000000000")
    info = {
        "id": "example",
        "extractor": "example",
        "availability": "public",
        "duration": 30,
        "formats": [fresh, old],
    }
    ydl = SimpleNamespace(extract_info=lambda *_a, **_k: info)
    result = media.resolve(ydl, "https://example.org")
    assert result["tracks"][0]["url"] == fresh["url"]
    info["formats"] = [dict(fresh, height=360), old]
    stale = media.resolve(ydl, "https://example.org")
    assert result["fingerprint"] == stale["fingerprint"]
    with pytest.raises(media.Rejected, match="address_expired"):
        media.download(ydl, stale["tracks"][0], tmp_path / "video", 100)


def test_public_metadata_does_not_allow_mismatched_id(monkeypatch):
    monkeypatch.setattr(youtube, "runtime_ready", lambda _: True)
    info = {
        "id": "eRsGyueVLvQ",
        "extractor": "youtube",
        "availability": "public",
        "duration": 60,
    }
    with YoutubeDL({"quiet": True}) as client:
        monkeypatch.setattr(client, "extract_info", lambda *a, **k: info)
        with pytest.raises(media.Rejected, match="context_changed"):
            media.resolve(client, "https://www.youtube.com/watch?v=YE7VzlLtp-4")


def test_protected_negative_and_timeline_drift(monkeypatch, tmp_path):
    with pytest.raises(media.Rejected, match="content_protected"):
        bilibili.bilibili_facts(
            {
                "bvid": BV,
                "state": 0,
                "rights": {
                    "pay": 0,
                    "download": 1,
                    "ugc_pay": 0,
                    "ugc_pay_preview": 0,
                },
                "is_upower_preview": True,
            },
            BV,
            None,
        )
    monkeypatch.setattr(
        media.subprocess,
        "check_output",
        lambda *_a, **_k: (
            b'{"format":{"duration":"30"},"streams":[{"codec_type":"audio","duration":"30","start_time":"5"},{"codec_type":"video","duration":"30","avg_frame_rate":"24/1"}]}'
        ),
    )
    with pytest.raises(media.Rejected, match="timeline_mismatch"):
        media.verify(tmp_path / "input.mp4", 30)


def test_total_byte_limit(tmp_path):
    response = Response(io.BytesIO(b"abcd"), "https://example.org", {})
    with pytest.raises(media.Rejected, match="too_large"):
        media.download(
            SimpleNamespace(urlopen=lambda _: response),
            VIDEO,
            tmp_path / "input",
            3,
        )
