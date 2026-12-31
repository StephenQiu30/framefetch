"""Offline parity fixtures captured before separating platform policies."""

import io
import json
from unittest.mock import Mock

import pytest
from yt_dlp.utils import DownloadError

from app.media import adapters, pipeline
from app.media.adapters import youtube
from app.media.contracts import MediaInfo, Rejected

BV = "BV1Nx411v76c"
SINGLE = {
    "ext": "mp4",
    "protocol": "https",
    "height": 1080,
    "vcodec": "avc1",
    "acodec": "aac",
    "url": "https://example.org/v",
}


@pytest.fixture(autouse=True)
def ready_runtime(monkeypatch):
    """Parity fixtures assume an available runtime, tested separately."""
    monkeypatch.setattr(youtube, "runtime_ready", lambda _: True)


def extractor(source="example", identity="example", **overrides):
    client = Mock(params={})
    client.extract_info.return_value = {
        "id": identity,
        "extractor": source,
        "duration": 30,
        "original_video_seconds": 30 if source == "douyin" else None,
        "formats": [SINGLE],
        "availability": "public",
        **overrides,
    }
    client.urlopen.return_value = io.StringIO(
        json.dumps(
            {
                "code": 0,
                "data": {
                    "bvid": BV,
                    "state": 0,
                    "rights": {
                        "download": 1,
                        "pay": 0,
                        "ugc_pay": 0,
                        "ugc_pay_preview": 0,
                    },
                    "pages": [{"page": 2, "cid": 4, "duration": 30}],
                },
            }
        )
    )
    return client


@pytest.mark.parametrize(
    "source,identity,url,digest",
    [
        (
            "example",
            "example",
            "https://example.org",
            "b1ee811ac262905093dbf31b5b96218a4ccdfa888a97352d92b01727255f5832",
        ),
        (
            "youtube",
            "YE7VzlLtp-4",
            "https://youtu.be/YE7VzlLtp-4",
            "8ad4270d0135a561620e5ef1530546f43ceaa4d851a32df083c086028b93616c",
        ),
        (
            "bilibili",
            BV + "_p2",
            f"https://m.bilibili.com/video/{BV}?p=2",
            "eb954f068b1af5c95daf23bd0d89a83e040929a098c146fd25dadd05ee331996",
        ),
        (
            "douyin",
            "123",
            "https://www.douyin.com/video/123",
            "8d2d3b20ddc0399e1767924d5572888ac9f707993918aa5634c4f72d45ded3ae",
        ),
    ],
)
def test_existing_selection_receipts(source, identity, url, digest):
    client = extractor(source, identity)
    result = pipeline.resolve(client, url)
    assert result["fingerprint"] == digest
    assert result["duration"] == 30
    assert len(result["tracks"]) == 1
    client.extract_info.assert_called_once()


@pytest.mark.parametrize(
    "url",
    [
        "https://YOUTU.BE./YE7VzlLtp-4",
        "https://M.YouTube.Com./shorts/YE7VzlLtp-4?share=1",
        "https://youtube.com/watch?v=YE7VzlLtp-4",
    ],
)
def test_aliases_share_one_extraction(url):
    client = extractor("youtube", "YE7VzlLtp-4")
    pipeline.resolve(client, url)
    client.extract_info.assert_called_once_with(
        "https://www.youtube.com/watch?v=YE7VzlLtp-4", download=False
    )


def test_registration_is_exact_and_atomic():
    sites = adapters.registry(extractor())
    assert sites.match("YouTube.com.") == "youtube"
    assert sites.match("youtube.com.example.org") is None
    assert sites.match("notyoutube.com") is None
    for key, aliases in [
        ("new", ("new.example", "YOUTUBE.COM.")),
        ("new", ("new.example", "NEW.example.")),
        ("youtube", ("new.example",)),
    ]:
        with pytest.raises(ValueError):
            sites.register(key, aliases, Mock())
        assert sites.match("new.example") is None


@pytest.mark.parametrize(
    "url,source,landing",
    [
        (
            "https://example.org/short",
            "example",
            "https://www.youtube.com/watch?v=x",
        ),
        ("https://example.org/short", "bilibili", None),
        ("https://youtube.com/watch?v=YE7VzlLtp-4", "example", None),
        ("https://youtu.be/YE7VzlLtp-4", "example", None),
        (
            "https://www.douyin.com/video/123",
            "douyin",
            "https://www.youtube.com/watch?v=x",
        ),
        ("https://example.org/short", "example", "http://127.0.0.1/video"),
    ],
)
def test_conflicting_or_unsafe_landing_cannot_trigger_another_extractor(
    url, source, landing
):
    client = extractor(source, "123", webpage_url=landing)
    with pytest.raises(
        ValueError, match="visibility_unverified|invalid_source"
    ):
        pipeline.resolve(client, url)
    client.extract_info.assert_called_once()
    client.urlopen.assert_not_called()


def test_shortlink_part_must_agree_with_catalog_and_extractor():
    landing = f"https://www.bilibili.com/video/{BV}/?p=2"
    client = extractor("bilibili", BV + "_p2", webpage_url=landing, duration=1)
    info = adapters.resolve("https://b23.tv/share", adapters.registry(client))
    assert (info.work, info.duration, info.duration_source) == (
        BV + ":4",
        30,
        "part_catalog",
    )
    assert info.public_evidence == "catalog_rights"
    client = extractor("bilibili", BV + "_p1", webpage_url=landing)
    with pytest.raises(Rejected, match="context_changed"):
        pipeline.resolve(client, "https://b23.tv/share")
    client.urlopen.assert_not_called()


@pytest.mark.parametrize(
    "overrides,reason",
    [
        ({"has_drm": True}, "content_protected"),
        ({"availability": None}, "visibility_unverified"),
        ({"duration": None}, "duration_unverified"),
        ({"duration": float("nan")}, "duration_unverified"),
        (
            {"formats": [{**SINGLE, "fragments": [{"url": "hidden"}]}]},
            "format_unavailable",
        ),
    ],
)
def test_specialized_rejection_is_final(overrides, reason):
    client = extractor("youtube", "YE7VzlLtp-4", **overrides)
    with pytest.raises(Rejected, match=reason):
        pipeline.resolve(client, "https://youtu.be/YE7VzlLtp-4")
    client.extract_info.assert_called_once()


def test_test_only_adapter_and_withdrawal(monkeypatch):
    class TestSite:
        def resolve(self, url: str) -> MediaInfo:
            if url.endswith("blocked"):
                raise Rejected("content_protected")
            return MediaInfo(
                "demo", "demo:1", 30.0, "catalog", "public", (SINGLE,)
            )

    client = extractor()
    sites = adapters.registry(client)
    sites.register("demo", ("site.example",), TestSite())
    url = "https://site.example/video"
    with monkeypatch.context() as patch:
        patch.setattr(adapters, "registry", lambda _: sites)
        chosen = pipeline.resolve(client, url)
        with pytest.raises(Rejected, match="content_protected"):
            pipeline.resolve(client, url + "/blocked")
        client.extract_info.assert_not_called()
        assert (
            pipeline.resolve(client, "https://example.org")["tracks"]
            == chosen["tracks"]
        )
    assert adapters.registry(client).match("site.example") is None
    assert pipeline.resolve(client, url)["tracks"] == chosen["tracks"]
    assert client.extract_info.call_count == 2


def test_private_candidate_fields_do_not_escape_the_attempt():
    track = {
        **SINGLE,
        "url": "https://cdn.example/opaque?token=sentinel",
        "http_headers": {"Authorization": "sentinel"},
        "vendor_blob": "sentinel",
    }
    client = extractor(formats=[track], vendor_payload="sentinel")
    media = adapters.resolve("https://example.org", adapters.registry(client))
    assert "vendor_blob" not in media.formats[0]
    assert "sentinel" not in repr(media)
    first = pipeline.resolve(client, "https://example.org")
    assert first["tracks"][0]["http_headers"] == track["http_headers"]
    assert (
        first["fingerprint"]
        == pipeline.resolve(extractor(), "https://example.org")["fingerprint"]
    )


@pytest.mark.parametrize(
    "url,message",
    [
        ("https://www.douyin.com/video/123", "Verification required"),
        (
            "https://www.youtube.com/watch?v=YE7VzlLtp-4",
            "Sign in to confirm you're not a bot",
        ),
    ],
)
def test_failure_only_carries_public_reason(
    url, message, monkeypatch, tmp_path, caplog
):
    client = extractor()
    client.extract_info.side_effect = DownloadError(message + " token=sentinel")
    monkeypatch.setattr(
        pipeline.yt_dlp.YoutubeDL, "extract_info", client.extract_info
    )
    failure = pipeline.process(url, tmp_path / "out", 100)
    assert failure == {"error": "challenge", "stage": "resolve"}
    assert "sentinel" not in caplog.text
    client.extract_info.assert_called_once()


def test_explicit_rate_limit_precedes_platform_hint(monkeypatch, tmp_path):
    from yt_dlp.networking import Response
    from yt_dlp.networking.exceptions import HTTPError

    upstream = HTTPError(
        Response(io.BytesIO(), "https://example.org", {"Retry-After": "5"}, 429)
    )
    error = DownloadError(
        "Fresh cookies needed", exc_info=(HTTPError, upstream, None)
    )
    monkeypatch.setattr(
        pipeline.yt_dlp.YoutubeDL, "extract_info", Mock(side_effect=error)
    )
    assert pipeline.process(
        "https://www.douyin.com/video/123", tmp_path / "video", 100
    ) == {
        "error": "rate_limited",
        "delay": 5,
        "retryable": True,
        "stage": "resolve",
    }
