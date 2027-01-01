"""Single-link input, exact selection, and execution recovery regressions."""

from unittest.mock import Mock

import pytest
from pydantic import ValidationError
from yt_dlp import YoutubeDL
from yt_dlp.extractor.youtube import YoutubeIE
from yt_dlp.utils import DownloadError

from app.downloads import service as tasks
from app.downloads.schemas import Link
from app.media import pipeline
from app.media.adapters import douyin, youtube
from app.media.contracts import Rejected

KEY = "A12345678_-"
YT = "https://www.youtube.com/watch?v=" + KEY
DY = "https://www.douyin.com/video/123"
SOURCE = "https://example.org/work"
ORIGINAL = {
    "url": "https://example.org/original.mp4",
    "ext": "mp4",
    "protocol": "https",
    "width": 1280,
    "height": 720,
    "fps": 30,
    "vcodec": "avc1",
    "acodec": "aac",
    "language": "fr",
    "filesize": 400,
}
EXPIRED = dict(ORIGINAL, url=ORIGINAL["url"] + "?expire=1000000000")
DUB = dict(ORIGINAL, language="en", url="https://example.org/dub.mp4")


def client(*formats, work="abc"):
    extractor = Mock(params={})
    extractor.extract_info.return_value = {
        "extractor": "example",
        "id": work,
        "availability": "public",
        "duration": 30,
        "formats": formats,
    }
    return extractor


@pytest.mark.parametrize(
    "url,expected",
    [
        (f"https://youtu.be/{KEY}?si=drop", YT),
        (f"https://m.youtube.com/shorts/{KEY}?feature=share", YT),
        (YT + "&t=5", YT),
        ("https://m.douyin.com/video/123?share_app_id=1", DY),
        (
            "https://v.douyin.com/Ab_c-D/?utm_source=drop",
            "https://v.douyin.com/Ab_c-D/",
        ),
        (
            "https://twitter.com/user/status/123/video/2?s=1",
            "https://x.com/i/web/status/123/video/2",
        ),
    ],
)
def test_persist_only_unambiguous_locator(url, expected):
    assert Link(url=url).url == expected


@pytest.mark.parametrize(
    "url",
    [
        f"https://youtu.be/{KEY}?v={KEY}",
        f"https://youtube.com/shorts/{KEY}?v=other",
        f"https://youtu.be/{KEY}#v=another",
        YT + "&video_id=other",
        YT + "&redirect=%2F%2Fexample.org%2Ftwo",
        YT + "&v=",
        YT + "&list=abc",
        YT + "&access_token=private",
        "https://youtu.be/short",
        "https://www.douyin.com/video/123?modal_id=321",
        "https://v.douyin.com/Abc/?other_id=321",
        "https://x.com/user/status/123/video/1?video=2",
        "https://x.com/user/status/123#video/2",
        "https://www.iesdouyin.com/share/video/opaque/",
        "https://v.douyin.com/a/b/",
        "https://www.douyin.com/note/123",
        "https://example.org/one\nhttps://example.org/two",
        "https://example.org/?next=https%3A%2F%2Fx.com%2Fuser%2Fstatus%2F1",
        "https://example.org/?%2574oken=secret",
        "https://example.org/?next=%2F%2Fexample.net%2Ftwo",
        "https://example.org/?next=blob%3Ahidden",
        "https://example.org/?next=https%25253A%25252F%25252Fexample.net",
        "https://example.org/a\u200bb",
    ],
)
def test_unsafe_or_ambiguous_input_never_creates_a_job(url):
    with pytest.raises(ValidationError):
        Link(url=url)


@pytest.mark.parametrize("single", [True, False])
@pytest.mark.parametrize("reverse", [True, False])
def test_filter_same_spec_before_ranking_alternatives(single, reverse):
    candidates = (DUB, ORIGINAL) if reverse else (ORIGINAL, DUB)
    if single:
        tracks = (*candidates, EXPIRED)
    else:
        audio = [
            dict(track, vcodec="none", ext="m4a")
            for track in (*candidates, EXPIRED)
        ]
        tracks = (
            *audio,
            dict(ORIGINAL, acodec="none", url="https://example.org/v"),
        )
    extractor = client(*tracks)
    plan = pipeline.resolve(extractor, SOURCE)
    assert plan["tracks"][-1]["url"] == ORIGINAL["url"]
    extractor.extract_info.assert_called_once()
    extractor.urlopen.assert_not_called()


def test_larger_format_on_retry_keeps_the_original_selection(session):
    job = tasks.submit(SOURCE)
    event = tasks.lookup(job).event_id
    first = tasks.claim(job, event)
    assert first == (SOURCE, None)
    digest = pipeline.resolve(client(ORIGINAL), SOURCE)["fingerprint"]
    assert tasks.bind(job, event, digest)
    tasks.finish(
        job, event, error="transient", stage="download", retryable=True
    )
    current = tasks.lookup(job).event_id
    assert tasks.claim(job, event) is None
    assert tasks.claim(job, current) == (SOURCE, digest)
    high = dict(
        ORIGINAL, width=1920, height=1080, url="https://example.org/other"
    )
    for tracks in [(high, ORIGINAL), (ORIGINAL, high)]:
        plan = pipeline.resolve(client(*tracks), SOURCE, selection=digest)
        assert plan["tracks"][0]["url"] == ORIGINAL["url"]
        assert tasks.bind(job, current, plan["fingerprint"])
    for changed in (client(high), client(ORIGINAL, work="def"), client(DUB)):
        with pytest.raises(Rejected, match="context_changed"):
            pipeline.resolve(changed, SOURCE, selection=digest)


def test_size_only_exclusion_is_not_a_missing_format():
    with pytest.raises(Rejected, match="too_large"):
        pipeline.resolve(client(ORIGINAL), SOURCE, limit=100)


@pytest.mark.parametrize(
    "selection,reason", [(None, "too_large"), ("other", "context_changed")]
)
def test_local_choice_failure_is_attributed_to_selection(
    monkeypatch, tmp_path, selection, reason
):
    extract = client(ORIGINAL).extract_info
    monkeypatch.setattr(YoutubeDL, "extract_info", extract)
    assert pipeline.process(SOURCE, tmp_path / "unused", 100, selection) == {
        "stage": "select",
        "error": reason,
    }
    extract.assert_called_once()


@pytest.mark.parametrize(
    "formats,local_calls,tracks",
    [
        ([], 0, 0),
        ([dict(ORIGINAL, protocol="m3u8_native")], 1, 0),
        ([dict(ORIGINAL, acodec="none")], 1, 0),
        ([ORIGINAL], 1, 1),
        (
            [
                dict(ORIGINAL, acodec="none", url="https://example.org/v"),
                dict(ORIGINAL, ext="m4a", vcodec="none", acodec="mp4a"),
            ],
            1,
            2,
        ),
    ],
)
def test_youtube_upstream_selection_vs_local_filter(
    monkeypatch, tmp_path, formats, local_calls, tracks
):
    """Run the locked yt-dlp selector on offline metadata without network I/O."""
    monkeypatch.setattr(youtube, "runtime_ready", lambda _: True)
    extract = Mock(
        return_value={
            "id": KEY,
            "title": "example",
            "availability": "public",
            "duration": 30,
            "formats": [dict(item) for item in formats],
        }
    )
    describe = Mock(wraps=youtube.describe_public)
    choose = Mock(wraps=pipeline.choose)
    fetch = Mock(side_effect=AssertionError("network access"))
    monkeypatch.setattr(YoutubeIE, "_real_extract", extract)
    monkeypatch.setattr(YoutubeDL, "urlopen", fetch)
    monkeypatch.setattr(youtube, "describe_public", describe)
    monkeypatch.setattr(pipeline, "choose", choose)
    result = pipeline.process(YT, tmp_path / "unused", 4096)
    extract.assert_called_once_with(YT)
    fetch.assert_not_called()
    # Both upstream rejection and local elimination report format_unavailable.
    assert describe.call_count == choose.call_count == local_calls
    if local_calls:
        assert len(describe.call_args.args[0]["formats"]) == len(formats)
        assert len(choose.call_args.args[0]) == len(formats)
    if tracks:
        assert len(result["tracks"]) == tracks
    else:
        assert result == {"error": "format_unavailable", "stage": "select"}


def test_no_formats_warning_does_not_mask_explicit_rate_limit(
    monkeypatch, tmp_path
):
    monkeypatch.setattr(youtube, "runtime_ready", lambda _: True)
    mock = Mock(
        side_effect=DownloadError(
            "The current session has been rate-limited by YouTube. No video formats"
        )
    )
    monkeypatch.setattr(YoutubeDL, "extract_info", mock)
    assert pipeline.process(YT, tmp_path / "unused", 4096) == {
        "error": "rate_limited",
        "stage": "resolve",
    }
    mock.assert_called_once()


@pytest.mark.parametrize("reverse", [True, False])
def test_youtube_prefers_verified_original_over_default(monkeypatch, reverse):
    monkeypatch.setattr(youtube, "runtime_ready", lambda _: True)
    formats = [
        dict(ORIGINAL, acodec="none", url="https://example.org/v"),
        dict(ORIGINAL, vcodec="none", language_preference=10),
        dict(DUB, vcodec="none", language_preference=5),
    ]
    extractor = client(*formats, work=KEY)
    info = extractor.extract_info.return_value
    info["extractor"] = "youtube"
    if reverse:
        info["formats"] = list(reversed(formats))
    plan = pipeline.resolve(extractor, YT)
    assert [t["url"] for t in plan["tracks"]] == [
        "https://example.org/v",
        ORIGINAL["url"],
    ]
    extractor.extract_info.assert_called_once()


@pytest.mark.parametrize(
    "ambiguous",
    [
        [ORIGINAL, DUB],
        [
            dict(ORIGINAL, language_preference=10),
            dict(DUB, language_preference=10),
        ],
        [dict(ORIGINAL, format_note="French dubbed")],
        [dict(ORIGINAL, language_preference=-10)],
        [
            dict(ORIGINAL, language_preference=5),
            dict(ORIGINAL, language_preference=-1),
        ],
        [dict(ORIGINAL, language_preference=10, format_note="Dubbed")],
    ],
)
def test_youtube_cannot_guess_an_audio_identity(monkeypatch, ambiguous):
    monkeypatch.setattr(youtube, "runtime_ready", lambda _: True)
    extractor = client(*ambiguous, work=KEY)
    extractor.extract_info.return_value["extractor"] = "youtube"
    with pytest.raises(Rejected, match="ambiguous_source"):
        pipeline.resolve(extractor, YT)


def test_youtube_original_cannot_be_replaced_by_same_language_dub(monkeypatch):
    monkeypatch.setattr(youtube, "runtime_ready", lambda _: True)
    extractor = client(dict(ORIGINAL, language_preference=10), work=KEY)
    info = extractor.extract_info.return_value
    info["extractor"] = "youtube"
    chosen = pipeline.resolve(extractor, YT)
    info["formats"] = [dict(ORIGINAL, language_preference=5)]
    with pytest.raises(Rejected, match="context_changed"):
        pipeline.resolve(extractor, YT, selection=chosen["fingerprint"])


@pytest.mark.parametrize(
    "locations,reason",
    [
        (["https://unrelated.example/video/123"], "visibility_unverified"),
        (
            ["https://douyin.com.evil.example/video/123"],
            "visibility_unverified",
        ),
        (["https://www.douyin.com:444/video/123"], "visibility_unverified"),
        (["http://www.douyin.com/video/123"], "visibility_unverified"),
        (["https://127.0.0.1/video/123"], "visibility_unverified"),
        ([DY + "?token=private"], "invalid_source"),
        (["https://v.douyin.com/one/"], "ambiguous_source"),
        (
            ["https://www.iesdouyin.com/share/video/123/", DY + "4"],
            "context_changed",
        ),
        (
            ["https://v.douyin.com/" + s for s in ("a", "b", "c")],
            "ambiguous_source",
        ),
    ],
)
def test_invalid_douyin_redirects_stop_before_further_io(
    monkeypatch, locations, reason
):
    redirect = Mock(side_effect=locations)
    monkeypatch.setattr(douyin, "_redirect", redirect)
    extractor = client(ORIGINAL)
    with pytest.raises(ValueError, match=reason):
        pipeline.resolve(extractor, "https://v.douyin.com/one/")
    assert redirect.call_count == len(locations)
    extractor.extract_info.assert_not_called()


def test_share_page_needs_matching_redirect_and_detail(monkeypatch):
    redirect = Mock(
        side_effect=[
            "https://www.iesdouyin.com/share/video/123/?mid=drop",
            "https://m.douyin.com/video/123",
        ]
    )
    monkeypatch.setattr(douyin, "_redirect", redirect)
    extractor = client(ORIGINAL, work="123")
    extractor.extract_info.return_value.update(
        extractor="douyin", webpage_url=DY, original_video_seconds=30
    )
    pipeline.resolve(extractor, "https://v.douyin.com/share/")
    extractor.extract_info.assert_called_once_with(DY, download=False)
    assert redirect.call_count == 2


@pytest.mark.parametrize(
    "other",
    [
        dict(ORIGINAL, filesize=401),
        dict(ORIGINAL, url="https://example.org/other.mp4"),
        dict(ORIGINAL, url="https://example.org/original.mp4?edition=preview"),
        dict(DUB, height=360),
    ],
)
def test_expiry_alone_does_not_authorize_a_different_file(other):
    selected = pipeline.resolve(client(other, EXPIRED), SOURCE)
    assert selected["tracks"][0]["url"] == EXPIRED["url"]


def test_shared_format_label_alone_cannot_identify_the_file():
    expired = dict(EXPIRED, format_id="same", filesize=None)
    other = dict(expired, url="https://example.org/other")
    plan = pipeline.resolve(client(other, expired), SOURCE)
    assert plan["tracks"][0]["url"] == EXPIRED["url"]


def test_equivalent_urls_can_have_different_extractor_list_positions():
    expired = dict(EXPIRED, format_id="18-1")
    live = dict(ORIGINAL, format_id="18-0")
    plan = pipeline.resolve(client(live, expired), SOURCE)
    assert plan["tracks"][0]["url"] == ORIGINAL["url"]


def test_explicit_download_required_even_if_playback_is_allowed(
    monkeypatch, tmp_path
):
    detail = {
        "aweme_id": "123",
        "status": {"private_status": 0},
        "video_control": {"allow_download": True},
        "video": {
            "play_addr": {"url_list": ["https://example.org/playback.mp4"]},
            "duration": 30000,
        },
    }
    monkeypatch.setattr(
        douyin.DouyinIE,
        "_download_json",
        Mock(return_value={"aweme_detail": detail}),
    )
    assert pipeline.process(DY, tmp_path / "unused", 4096) == {
        "stage": "resolve",
        "error": "visibility_unverified",
    }
