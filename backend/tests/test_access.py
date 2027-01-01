"""Exercise platform access signals before the extractor merges candidates."""

import io
import json
from unittest.mock import Mock
from urllib.parse import parse_qs, urlsplit

import pytest
from direct_samples import (
    DOUYIN,
    FULL,
    LIMIT,
    YOUTUBE,
    douyin_detail,
    youtube_page,
)
from yt_dlp import YoutubeDL
from yt_dlp.extractor.youtube import YoutubeIE
from yt_dlp.networking import Response
from yt_dlp.networking.exceptions import HTTPError

from app.media import pipeline
from app.media.adapters import youtube

KEY = YOUTUBE.partition("?v=")[2]


@pytest.mark.parametrize(
    "status,reason,expected",
    [
        ("LOGIN_REQUIRED", "Sign in to confirm you're not a bot", "challenge"),
        ("LOGIN_REQUIRED", "Sign in to view this video", "login_required"),
        ("LOGIN_REQUIRED", "Please sign in", "login_required"),
        ("LOGIN_REQUIRED", "Private video", "content_protected"),
        ("LOGIN_REQUIRED", "Verify your age", "content_protected"),
        ("AGE_CHECK_REQUIRED", "", "content_protected"),
        ("UNPLAYABLE", "This video is members-only", "content_protected"),
    ],
)
@pytest.mark.parametrize("case", ["empty", "full"])
def test_restricted_player_never_supplies_a_file(
    monkeypatch, offline, tmp_path, status, reason, expected, case
):
    _, calls = offline
    page = youtube_page(KEY, case)
    page[4][0]["playabilityStatus"] = {"status": status, "reason": reason}
    mock = Mock(return_value=page)
    monkeypatch.setattr(YoutubeIE, "_initial_extract", mock)
    assert pipeline.process(YOUTUBE, tmp_path / "out.mp4", LIMIT) == {
        "stage": "resolve",
        "error": expected,
    }
    assert not calls
    mock.assert_called_once()


@pytest.mark.parametrize("reverse", [False, True])
@pytest.mark.parametrize(
    "status,reason",
    [
        ("ERROR", "Player unavailable"),
        ("UNPLAYABLE", "Video unavailable"),
        ("LOGIN_REQUIRED", "Please sign in"),
    ],
)
def test_failed_player_does_not_shadow_complete_original(
    monkeypatch, offline, tmp_path, reverse, status, reason
):
    files, calls = offline
    page = youtube_page(KEY, "full")
    other = youtube_page(KEY, "unmarked")[4][0]
    other["playabilityStatus"] = {"status": status, "reason": reason}
    other["streamingData"]["formats"].pop(0)
    page[4].insert(int(reverse), other)
    mock = Mock(return_value=page)
    monkeypatch.setattr(YoutubeIE, "_initial_extract", mock)
    path = tmp_path / "out.mp4"
    plan = pipeline.process(YOUTUBE, path, LIMIT)
    assert plan["tracks"][0]["url"] == FULL
    assert pipeline.process(plan, path, LIMIT)["duration"] == 4
    assert calls == [FULL] and path.read_bytes() == files[FULL]
    mock.assert_called_once()


@pytest.mark.parametrize("reverse", [False, True])
@pytest.mark.parametrize(
    "screen,expected",
    [
        ({"playerCaptchaViewModel": {}}, "challenge"),
        (
            {
                "playerErrorMessageRenderer": {
                    "reason": {
                        "simpleText": "Sign in to confirm you're not a bot"
                    }
                }
            },
            "challenge",
        ),
        (
            {
                "playerLegacyDesktopYpcTrailerRenderer": {
                    "trailerVideoId": "another"
                }
            },
            "content_protected",
        ),
        (
            {
                "playerErrorMessageRenderer": {
                    "reason": {"simpleText": "Private video"}
                }
            },
            "content_protected",
        ),
    ],
)
def test_player_restrictions_precede_residual_streams(
    monkeypatch, offline, tmp_path, screen, expected, reverse
):
    _, calls = offline
    page = youtube_page(KEY, "full")
    other = youtube_page(KEY, "unmarked")[4][0]
    other["streamingData"]["formats"].pop(0)
    other["playabilityStatus"] = {"status": "UNPLAYABLE", "errorScreen": screen}
    page[4].insert(int(reverse), other)
    monkeypatch.setattr(YoutubeIE, "_initial_extract", Mock(return_value=page))
    assert pipeline.process(YOUTUBE, tmp_path / "out.mp4", LIMIT) == {
        "stage": "resolve",
        "error": expected,
    }
    assert not calls


@pytest.mark.parametrize("case", ["empty", "full"])
@pytest.mark.parametrize(
    "warning",
    [
        "n challenge solving failed: Some (or all) formats may be missing",
        "One or more player clients are being asked to sign in",
    ],
)
def test_partial_warning_is_not_a_platform_challenge(
    monkeypatch, offline, tmp_path, capsys, caplog, case, warning
):
    _, calls = offline

    def initial(self, *args):
        self.report_warning(warning + " private-sentinel")
        return youtube_page(KEY, case)

    monkeypatch.setattr(YoutubeIE, "_initial_extract", initial)
    plan = pipeline.process(YOUTUBE, tmp_path / "out.mp4", LIMIT)
    if case == "empty":
        assert plan == {"error": "format_unavailable", "stage": "select"}
    else:
        assert plan["tracks"][0]["url"] == FULL
    assert not calls
    assert (
        "private-sentinel"
        not in repr(plan) + repr(capsys.readouterr()) + caplog.text
    )


def test_component_failure_precedes_player_access(
    monkeypatch, offline, tmp_path
):
    _, calls = offline
    page = Mock(side_effect=AssertionError("player request"))
    monkeypatch.setattr(YoutubeIE, "_initial_extract", page)
    monkeypatch.setattr(youtube, "runtime_ready", lambda _: False)
    assert pipeline.process(YOUTUBE, tmp_path / "out.mp4", LIMIT) == {
        "stage": "resolve",
        "error": "runtime_unavailable",
    }
    assert not calls
    page.assert_not_called()


def detail_response(monkeypatch, body, status=200):
    """Substitute HTTP alone. Keep the actual JSON parser and warning logger."""
    send = YoutubeDL.urlopen
    requests = []

    def local(self, req):
        url = urlsplit(req.url)
        if url.hostname != "www.douyin.com":
            return send(self, req)
        assert url.path.endswith("/aweme/detail/")
        requests.append(parse_qs(url.query)["aweme_id"])
        response = Response(
            io.BytesIO(body),
            req.url,
            {"Content-Type": "application/json"},
            status=status,
        )
        if status != 200:
            raise HTTPError(response)
        return response

    monkeypatch.setattr(YoutubeDL, "urlopen", local)
    return requests


@pytest.mark.parametrize(
    "status,body,reason",
    [
        (403, b"private-sentinel", "network_blocked"),
        (429, b"", "rate_limited"),
        (503, b"", "transient"),
        (200, b"", "resolve_failed"),
        (200, b"<html>private-sentinel</html>", "resolve_failed"),
        (200, b'{"aweme_detail":[]}', "resolve_failed"),
        (200, b'{"aweme_detail":{}}', "resolve_failed"),
        (200, b'{"renamed":{}}', "resolve_failed"),
    ],
)
def test_detail_status_before_generic_hint(
    monkeypatch, offline, tmp_path, caplog, capsys, status, body, reason
):
    _, calls = offline
    requests = detail_response(monkeypatch, body, status)
    result = pipeline.process(DOUYIN, tmp_path / "out.mp4", LIMIT)
    assert (result["stage"], result["error"]) == ("resolve", reason)
    assert bool(result.get("retryable")) == (status == 503)
    assert requests == [["123"]] and not calls
    assert "private-sentinel" not in repr(result) + caplog.text + repr(
        capsys.readouterr()
    )


def test_file_denial_does_not_repeat_detail(monkeypatch, offline, tmp_path):
    files, calls = offline
    detail = douyin_detail(len(files[FULL]))
    requests = detail_response(
        monkeypatch, json.dumps({"aweme_detail": detail}).encode()
    )
    path = tmp_path / "out.mp4"
    plan = pipeline.process(DOUYIN, path, LIMIT)
    assert requests == [["123"]] and not calls

    def deny_file(self, req):
        calls.append(req.url)
        raise HTTPError(Response(io.BytesIO(), req.url, {}, status=403))

    monkeypatch.setattr(YoutubeDL, "urlopen", deny_file)
    assert pipeline.process(plan, path, LIMIT) == {
        "stage": "download",
        "error": "network_blocked",
    }
    assert calls == [FULL] and not path.exists()


@pytest.mark.parametrize("addresses", [[None, FULL, ""], [FULL, "  "], [FULL]])
def test_only_empty_slots_in_the_same_download_item_are_ignored(
    monkeypatch, offline, tmp_path, addresses
):
    files, calls = offline
    d = douyin_detail(len(files[FULL]))
    d["video"]["download_addr"]["url_list"] = addresses
    requests = detail_response(
        monkeypatch, json.dumps({"aweme_detail": d}).encode()
    )
    path = tmp_path / "out.mp4"
    plan = pipeline.process(DOUYIN, path, LIMIT)
    assert plan["tracks"][0]["url"] == FULL
    assert pipeline.process(plan, path, LIMIT)["delivery"] == "single"
    assert calls == [FULL] and requests == [["123"]]
    assert path.read_bytes() == files[FULL]


@pytest.mark.parametrize(
    "addresses", [[None, ""], ["   "], [FULL, {}], [FULL, False]]
)
def test_ambiguous_or_missing_download_never_uses_playback(
    monkeypatch, offline, tmp_path, addresses
):
    files, calls = offline
    d = douyin_detail(len(files[FULL]))
    d["video"]["download_addr"]["url_list"] = addresses
    requests = detail_response(
        monkeypatch, json.dumps({"aweme_detail": d}).encode()
    )
    assert pipeline.process(DOUYIN, tmp_path / "out.mp4", LIMIT) == {
        "stage": "resolve",
        "error": "visibility_unverified",
    }
    assert not calls and requests == [["123"]]
