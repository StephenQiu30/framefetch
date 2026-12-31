"""Compare native yt-dlp and the application on the same offline inputs."""

import io
import json
import socket
import subprocess
from pathlib import Path
from unittest.mock import Mock

import pytest
from direct_samples import (
    AUDIO,
    BASE,
    DAMAGED,
    DOUYIN,
    FULL,
    LIMIT,
    PLAYLIST,
    STALE,
    VIDEO,
    YOUTUBE,
    douyin_detail,
    make_media,
    response,
    youtube_page,
)
from direct_x import sample_post
from yt_dlp import YoutubeDL
from yt_dlp.extractor.tiktok import DouyinIE
from yt_dlp.extractor.youtube import YoutubeIE
from yt_dlp.networking import Response
from yt_dlp.networking.exceptions import HTTPError, TransportError
from yt_dlp.utils import DownloadError

from app.media import pipeline
from app.media.adapters import douyin, youtube
from app.media.contracts import Rejected
from app.media.selection import choose, fingerprint
from app.media.verification import verify


@pytest.fixture(scope="module")
def media(tmp_path_factory):
    return make_media(tmp_path_factory.mktemp("counter"))


@pytest.fixture
def offline(monkeypatch, media):
    """Deny external connections even if a requested test response is missing."""
    files = media.copy()
    calls = []

    def local(_self, req):
        url = req if isinstance(req, str) else req.url
        calls.append(url)
        return response(files, url)

    def deny(*_args, **_kwargs):
        pytest.fail("unexpected network access")

    monkeypatch.setattr(socket, "getaddrinfo", deny)
    monkeypatch.setattr(socket.socket, "connect", deny)
    monkeypatch.setattr(YoutubeDL, "urlopen", local)
    monkeypatch.setattr(youtube, "runtime_ready", lambda _: True)
    return files, calls


def native(
    page: str, path: Path, *, limit: int = LIMIT, skip_missing: bool = False
) -> None:
    """Use the locked downloader with strict fragments unless testing loss."""
    with YoutubeDL(
        {
            "quiet": True,
            "no_warnings": True,
            "noprogress": True,
            "cachedir": False,
            "remote_components": [],
            "format": "bestvideo+bestaudio/best",
            "outtmpl": str(path),
            "max_filesize": limit,
            "retries": 0,
            "fragment_retries": 0,
            "skip_unavailable_fragments": skip_missing,
            "hls_prefer_native": True,
        }
    ) as client:
        assert client.download([page]) == 0


def decoded(path: Path) -> bytes:
    """Compare decoded tracks, including frame order, across MP4 remuxes."""
    return subprocess.check_output(
        [
            "ffmpeg",
            "-v",
            "error",
            "-xerror",
            "-protocol_whitelist",
            "file",
            "-i",
            str(path),
            "-map",
            "0:v",
            "-map",
            "0:a",
            "-f",
            "streamhash",
            "-",
        ]
    )


@pytest.mark.parametrize(
    "case,targets",
    [("full", [FULL]), ("split", [VIDEO, AUDIO]), ("damaged", [FULL])],
)
def test_youtube_full_length_and_original(
    monkeypatch, offline, tmp_path, case, targets
):
    files, calls = offline
    page = Mock(side_effect=lambda *args: youtube_page(args[-1], case))
    monkeypatch.setattr(YoutubeIE, "_initial_extract", page)
    original = tmp_path / "source.mp4"
    reference = tmp_path / "native.mp4"
    final = tmp_path / "app.mp4"
    original.write_bytes(files[FULL])
    assert sum(len(files[url]) for url in targets) <= LIMIT
    native(YOUTUBE, reference)
    assert verify(reference, 4)["height"] == 96
    assert sorted(calls) == sorted(targets)
    calls.clear()

    selection = pipeline.process(YOUTUBE, final, LIMIT)
    assert calls == []
    result = pipeline.process(selection, final, LIMIT)
    assert result.get("source_duration") == 4, result
    assert calls == targets
    assert page.call_count == 2
    assert decoded(original) == decoded(reference) == decoded(final)


@pytest.mark.parametrize("case", ["empty", "full"])
def test_missing_or_oversized_file_cannot_count_as_native_success(
    monkeypatch, offline, tmp_path, case
):
    files, calls = offline
    size = len(files[FULL])
    limit = size - 1
    page = Mock(
        side_effect=lambda *args: youtube_page(args[-1], case, full_size=size)
    )
    monkeypatch.setattr(YoutubeIE, "_initial_extract", page)
    reference = tmp_path / "native.mp4"
    if case == "empty":
        with pytest.raises(DownloadError):
            native(YOUTUBE, reference, limit=limit)
        assert not calls
    else:
        # The locked downloader can return zero after skipping an oversized file.
        native(YOUTUBE, reference, limit=limit)
        assert calls == [FULL]
    assert not reference.exists()
    calls.clear()
    choose_local = Mock(wraps=pipeline.choose)
    monkeypatch.setattr(pipeline, "choose", choose_local)
    final = tmp_path / "app.mp4"
    assert pipeline.process(YOUTUBE, final, limit) == {
        "stage": "select",
        "error": "format_unavailable" if case == "empty" else "too_large",
    }
    assert choose_local.call_count == (0 if case == "empty" else 1)
    assert page.call_count == 2
    assert not calls and not final.exists()


def test_late_damage_signal_never_downgrades_a_bound_selection(
    monkeypatch, offline, tmp_path
):
    _, calls = offline
    key = YOUTUBE.partition("?v=")[2]
    page = Mock(
        side_effect=[
            youtube_page(key, "unmarked"),
            youtube_page(key, "damaged"),
        ]
    )
    monkeypatch.setattr(YoutubeIE, "_initial_extract", page)
    path = tmp_path / "delivery.mp4"
    first = pipeline.process(YOUTUBE, path, LIMIT)
    assert first["tracks"][0]["url"] == DAMAGED
    retry = pipeline.process(YOUTUBE, path, LIMIT, first["fingerprint"])
    assert retry["fingerprint"] == first["fingerprint"]
    assert retry["tracks"][0]["url"] == DAMAGED
    assert pipeline.process(retry, path, LIMIT) == {
        "stage": "verify",
        "error": "duration_mismatch",
    }
    assert calls == [DAMAGED]


@pytest.mark.parametrize("missing", [False, True])
def test_native_vod_does_not_enable_manifest_downloads(
    monkeypatch, offline, tmp_path, missing
):
    files, calls = offline
    page = Mock(side_effect=lambda *args: youtube_page(args[-1], "playlist"))
    monkeypatch.setattr(YoutubeIE, "_initial_extract", page)
    source = tmp_path / "source.mp4"
    source.write_bytes(files[FULL])
    reference = tmp_path / "native.mp4"
    if missing:
        del files[BASE + "vod1.ts"]
        with pytest.raises(DownloadError):
            native(YOUTUBE, reference)
        assert not reference.exists()
        # A successful native exit with skipping enabled can hide missing frames.
        skipped = tmp_path / "skipped.mp4"
        native(YOUTUBE, skipped, skip_missing=True)
        assert (
            decoded(skipped).splitlines()[0] != decoded(source).splitlines()[0]
        )
    else:
        native(YOUTUBE, reference)
        assert verify(reference, 4)["height"] == 96
        assert (
            decoded(reference).splitlines()[0]
            == decoded(source).splitlines()[0]
        )
    assert BASE + "vod1.ts" in calls
    calls.clear()
    final = tmp_path / "app.mp4"
    assert pipeline.process(YOUTUBE, final, LIMIT) == {
        "stage": "select",
        "error": "format_unavailable",
    }
    assert calls == [PLAYLIST]
    assert not final.exists()


@pytest.mark.parametrize("reverse", [False, True])
def test_douyin_duplicate_labels_keep_one_live_mirror(
    monkeypatch, offline, tmp_path, reverse
):
    files, calls = offline
    detail = douyin_detail(len(files[FULL]))
    if reverse:
        detail["video"]["download_addr"]["url_list"].reverse()
    fetch = Mock(return_value={"aweme_detail": detail})
    monkeypatch.setattr(douyin.DouyinIE, "_download_json", fetch)
    final = tmp_path / "app.mp4"
    plan = pipeline.process(DOUYIN, final, LIMIT)
    assert not calls
    assert "video123" not in json.dumps(plan)
    assert "download_group" not in json.dumps(plan)
    result = pipeline.process(plan, final, LIMIT)
    assert result.get("source_duration") == 4, result
    assert calls == [FULL]
    assert final.read_bytes() == files[FULL]
    fetch.assert_called_once()


def test_douyin_native_file_and_app_are_identical(
    monkeypatch, offline, tmp_path
):
    files, calls = offline
    detail = douyin_detail(len(files[FULL]))
    del detail["video"]["play_addr"]
    detail["video"]["download_addr"]["url_list"] = [FULL]
    fetch = Mock(return_value={"aweme_detail": detail})
    monkeypatch.setattr(DouyinIE, "_download_json", fetch)
    reference = tmp_path / "native.mp4"
    final = tmp_path / "received.mp4"
    native(DOUYIN, reference)
    plan = pipeline.process(DOUYIN, final, LIMIT)
    assert pipeline.process(plan, final, LIMIT) == verify(reference, 4) | {
        "delivery": "single"
    }
    assert calls == [FULL, FULL]
    assert fetch.call_count == 2


@pytest.mark.parametrize(
    "change",
    [
        {"uri": None},
        {"uri": ""},
        {"uri": FULL},
        {"data_size": 0},
        {"data_size": None},
        {"data_size": True},
    ],
)
def test_douyin_same_size_or_label_cannot_prove_identity(
    monkeypatch, offline, tmp_path, change
):
    files, calls = offline
    detail = douyin_detail(len(files[FULL]))
    detail["video"]["download_addr"].update(change)
    fetch = Mock(return_value={"aweme_detail": detail})
    monkeypatch.setattr(douyin.DouyinIE, "_download_json", fetch)
    final = tmp_path / "received.mp4"
    plan = pipeline.process(DOUYIN, final, LIMIT)
    assert plan["tracks"][0]["url"] == STALE
    assert pipeline.process(plan, final, LIMIT)["error"] == "address_expired"
    assert not calls and not final.exists()
    fetch.assert_called_once()


@pytest.mark.parametrize(
    "fault, reason",
    [
        ("forbidden", "network_blocked"),
        ("timeout", "transient"),
        ("partial", "incomplete"),
        ("cut", "incomplete"),
    ],
)
def test_douyin_never_retries_unexpired_hosts_on_transfer_error(
    monkeypatch, offline, tmp_path, fault, reason
):
    files, calls = offline
    detail = douyin_detail(len(files[FULL]))
    other = BASE + "alternative.mp4"
    detail["video"]["download_addr"]["url_list"] = [other, FULL]
    fetch = Mock(return_value={"aweme_detail": detail})
    monkeypatch.setattr(douyin.DouyinIE, "_download_json", fetch)
    final = tmp_path / "received.mp4"
    plan = pipeline.process(DOUYIN, final, LIMIT)

    def broken(_self, req):
        calls.append(req.url)
        if fault == "timeout":
            raise TransportError(cause=TimeoutError())
        if fault == "forbidden":
            raise HTTPError(Response(io.BytesIO(), req.url, {}, status=403))
        return Response(
            io.BytesIO(files[FULL][:256]),
            req.url,
            {},
            status=206 if fault == "partial" else 200,
        )

    monkeypatch.setattr(YoutubeDL, "urlopen", broken)
    result = pipeline.process(plan, final, LIMIT)
    assert (result["stage"], result["error"]) == ("download", reason)
    assert bool(result.get("retryable")) == (fault == "timeout")
    assert calls == [FULL]
    fetch.assert_called_once()


def test_intact_audio_ranks_first_without_rebinding_or_exceeding_budget():
    track = {"protocol": "https", "ext": "mp4", "filesize": 50}
    video = dict(track, url=VIDEO, vcodec="avc1", acodec="none")
    audio = dict(track, url=AUDIO, vcodec="none", acodec="aac", filesize=60)
    partial = dict(
        audio, url=BASE + "partial.m4a", possibly_damaged=True, filesize=10
    )
    assert choose([video, audio, partial], 110) == [video, audio]
    assert choose([video, partial, audio], 110) == [video, audio]
    assert choose([video, audio, partial], 60) == [video, partial]
    marked = [video, dict(audio, possibly_damaged=True)]
    assert fingerprint("test", 4, marked) == fingerprint(
        "test", 4, [video, audio]
    )


@pytest.mark.parametrize("suffix", ["", "/video/2"])
@pytest.mark.parametrize("reverse", [False, True])
def test_offline_x_uses_original_positions(
    monkeypatch, offline, tmp_path, suffix, reverse
):
    files, calls = offline
    page = "https://x.com/name/status/341" + suffix
    final = tmp_path / "received.mp4"
    # The production registry must never use an inferred grant.
    assert (
        pipeline.process(page, final, LIMIT)["error"] == "visibility_unverified"
    )
    post = sample_post("341")
    if reverse:
        post.media.reverse()
    sites = pipeline.adapters.registry(Mock())
    sites.adapters["twitter"] = post
    monkeypatch.setattr(pipeline.adapters, "registry", lambda _: sites)
    plan = pipeline.process(page, final, LIMIT)
    assert not calls
    assert pipeline.process(plan, final, LIMIT)["duration"] == 4
    assert calls == [FULL]
    assert final.read_bytes() == files[FULL]


def test_x_position_selects_only_the_specified_original_video():
    post = sample_post("341")
    post.post["attachments"]["media_keys"].append("second")
    post.order = ("photo", "clip", "second")
    post.media.insert(0, dict(post.media[1], media_key="second"))
    post.files["341", "second"] = BASE + "second.mp4"
    first = post.resolve("https://x.com/name/status/341/video/2")
    second = post.resolve("https://twitter.com/name/status/341/video/3")
    assert first.work != second.work
    assert first.formats[0]["url"] == FULL
    assert second.formats[0]["url"] == BASE + "second.mp4"


@pytest.mark.parametrize(
    "change,position",
    [
        ("order", 2),
        ("conflict", 2),
        ("missing", 2),
        ("duplicate", 2),
        ("wrong_post", 2),
        ("quoted_only", None),
        ("retweet", 2),
        ("multiple", None),
        ("photo", 1),
        ("outside", 3),
        ("playback_only", 2),
        ("wrong_file", 2),
    ],
)
def test_x_no_attachment_or_file_guessing(change, position):
    post = sample_post("341")
    url = "https://x.com/i/web/status/341"
    if position:
        url += f"/video/{position}"
    if change == "order":
        post.order = None
    elif change == "conflict":
        post.order = ("clip", "photo")
    elif change == "missing":
        post.media.pop(1)
    elif change == "duplicate":
        post.media.append(post.media[1])
    elif change == "wrong_post":
        post.post["id"] = "999"
    elif change == "quoted_only":
        post.post["attachments"]["media_keys"] = ["photo"]
    elif change == "retweet":
        post.post["referenced_tweets"][0]["type"] = "retweeted"
    elif change == "multiple":
        post.post["attachments"]["media_keys"].append("second")
        post.media.append(dict(post.media[1], media_key="second"))
    elif change == "playback_only":
        post.files.clear()
    elif change == "wrong_file":
        del post.files[("341", "clip")]
    with pytest.raises(Rejected):
        post.resolve(url)
