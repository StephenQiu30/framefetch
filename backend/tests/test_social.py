"""Social URL, permission and media identity regressions without network I/O."""

import io
import json
from unittest.mock import Mock

import pytest
from pydantic import ValidationError

from app.downloads.schemas import Link
from app.media import adapters, pipeline
from app.media.contracts import Rejected

BV = "BV1Nx411v76c"
PLAYER = "https://player.bilibili.com/player.html?"
HOST = "https://framatube.org"
SHORT = "123456789abcdefghijkmn"
UID = "12345678-1234-4321-8123-123456789abc"
ENTRY = f"{HOST}/w/{SHORT}"
WATCH = f"{HOST}/videos/watch/{UID}"


def response(data, url=None):
    body = io.StringIO(json.dumps(data))
    body.url = url
    return body


@pytest.mark.parametrize(
    "post",
    [
        "https://x.com/name/status/123",
        "https://X.COM./i/web/status/123/",
        "https://mobile.twitter.com/name/status/123?s=20",
        "https://www.twitter.com/name/status/123?utm_source=sentinel",
    ],
)
def test_x_entry_does_not_request_a_page_or_guess_permission(post):
    client = Mock()
    entry = Link(url=post).url
    assert entry == "https://x.com/i/web/status/123"
    with pytest.raises(Rejected, match="visibility_unverified"):
        pipeline.resolve(client, entry)
    assert not client.mock_calls


def test_x_position_preserved_and_aliases_exact():
    post = "https://twitter.com/name/status/123/video/2?t=sentinel"
    assert Link(url=post).url == "https://x.com/i/web/status/123/video/2"
    sites = adapters.registry(Mock())
    assert sites.match("x.com.example.org") is None
    assert sites.match("nottwitter.com") is None
    with pytest.raises(Rejected, match="visibility_unverified"):
        adapters.resolve("https://t.co/unknown", sites)


@pytest.mark.parametrize(
    "path",
    [
        "/account",
        "/messages/123",
        "/i/spaces/live",
        "/name/status/123/photo/1",
        "/name/status/123/video/0",
        "/name/status/123/video/1/video/2",
    ],
)
def test_non_video_x_input_rejected_before_submission(path):
    with pytest.raises(ValidationError):
        Link(url="https://x.com" + path)


@pytest.mark.parametrize(
    "query",
    [
        "bvid=" + BV + "&page=2",
        "bvid=" + BV + "&p=2&autoplay=0",
        "bvid=" + BV + "&aid=7&cid=42&page=2",
        "aid=7&page=2",
        "bvid=" + BV + "&cid=42",
        "aid=7&cid=42",
    ],
)
def test_player_binds_the_exact_part_to_the_catalog(query):
    client = Mock()
    client.extract_info.return_value = {
        "id": BV + "_p2",
        "extractor": "bilibili",
        "formats": [],
    }
    data = {
        "state": 0,
        "bvid": BV,
        "aid": 7,
        "rights": {"download": 1, "pay": 0, "ugc_pay": 0, "ugc_pay_preview": 0},
        "pages": [{"page": 2, "cid": 42, "duration": 30}],
    }
    client.urlopen.side_effect = lambda _: response({"code": 0, "data": data})
    media = adapters.resolve(PLAYER + query, adapters.registry(client))
    assert media.work == BV + ":42"
    client.urlopen.assert_called_once()
    client.extract_info.assert_called_once_with(
        f"https://www.bilibili.com/video/{BV}/?p=2", download=False
    )
    with pytest.raises(Rejected, match="context_changed"):
        pipeline.resolve(client, PLAYER + f"bvid={BV}&cid=42&p=1")
    for wrong in ("aid=8", "cid=43"):
        with pytest.raises(Rejected, match="context_changed"):
            pipeline.resolve(client, PLAYER + f"bvid={BV}&p=2&{wrong}")


@pytest.mark.parametrize(
    "query",
    [
        "cid=44",
        "bvid=" + BV + "&p=1&page=2",
        "bvid=" + BV + "&bvid=other",
        "bvid=" + BV + "&page=0",
        "aid=72&cid=7&cid=8",
    ],
)
def test_ambiguous_player_inputs(query):
    with pytest.raises(Rejected, match="ambiguous_source"):
        pipeline.resolve(Mock(), PLAYER + query)


@pytest.fixture
def record():
    return {
        "uuid": UID,
        "shortUUID": SHORT,
        "url": WATCH,
        "isLive": False,
        "isLocal": True,
        "privacy": {"id": 1},
        "state": {"id": 1},
        "licence": {"id": 2},
        "downloadEnabled": True,
        "duration": 98,
        "files": [],
        "streamingPlaylists": [
            {
                "playlistUrl": HOST + "/stream.m3u8",
                "files": [
                    {
                        "fileDownloadUrl": (
                            HOST
                            + "/download/streaming-playlists/hls/videos/"
                            + UID
                            + "-1080-fragmented.mp4"
                        ),
                        "fps": 24,
                        "height": 1080,
                        "width": 1920,
                        "size": 20000,
                        "hasVideo": True,
                        "hasAudio": True,
                    }
                ],
            }
        ],
    }


def peer_client(record):
    client = Mock()
    client.urlopen.side_effect = lambda url: response(record, url)
    return client


def test_peer_direct_mp4_and_aliases_bind_one_receipt(record):
    client = peer_client(record)
    short = pipeline.resolve(client, ENTRY)
    client.urlopen.assert_called_once_with(f"{HOST}/api/v1/videos/{SHORT}")
    assert short == pipeline.resolve(client, WATCH)
    assert short["duration"] == 98
    assert len(short["tracks"]) == 1
    assert short["tracks"][0]["url"].endswith(".mp4")
    client.extract_info.assert_not_called()


@pytest.mark.parametrize(
    "change,reason",
    [
        ({"uuid": "wrong"}, "context_changed"),
        ({"url": "https://example.org/video"}, "context_changed"),
        ({"shortUUID": "other"}, "context_changed"),
        ({"privacy": {"id": 3}}, "content_protected"),
        ({"privacy": {"id": True}}, "visibility_unverified"),
        ({"state": None}, "visibility_unverified"),
        ({"licence": {"id": 9}}, "visibility_unverified"),
        ({"licence": []}, "visibility_unverified"),
        ({"downloadEnabled": False}, "content_protected"),
        ({"downloadEnabled": None}, "visibility_unverified"),
        ({"isLocal": False}, "visibility_unverified"),
        ({"isPasswordProtected": True}, "content_protected"),
        ({"isLive": True}, "content_unavailable"),
        ({"duration": 0}, "duration_unverified"),
        ({"streamingPlaylists": []}, "format_unavailable"),
    ],
)
def test_peer_requires_affirmative_evidence(record, change, reason):
    client = peer_client({**record, **change})
    with pytest.raises(Rejected, match=reason):
        pipeline.resolve(client, ENTRY)
    client.extract_info.assert_not_called()
    client.urlopen.assert_called_once()


@pytest.mark.parametrize(
    "change",
    [
        {"fileDownloadUrl": None, "fileUrl": HOST + "/stream.mp4"},
        {"fileDownloadUrl": "https://example.org/download/foreign.mp4"},
        {"fileDownloadUrl": HOST + "/download/web-videos/other-1080.mp4"},
        {"hasAudio": False},
        {"hasVideo": False},
        {"size": -1},
        {"fps": "not a number"},
    ],
)
def test_peer_rejects_previews_and_unbound_tracks(record, change):
    record["streamingPlaylists"][0]["files"][0].update(change)
    with pytest.raises(Rejected, match="format_unavailable"):
        pipeline.resolve(peer_client(record), ENTRY)


@pytest.mark.parametrize(
    "site,url",
    [
        ("TikTok", "https://www.tiktok.com/@owner/video/123"),
        ("Instagram", "https://www.instagram.com/reel/abc/"),
        ("XiaoHongShu", "https://www.xiaohongshu.com/explore/123"),
        ("Weibo", "https://weibo.com/123/abc"),
        ("Kuaishou", "https://www.kuaishou.com/short-video/abc"),
        ("Facebook", "https://www.facebook.com/reel/123"),
        ("Reddit", "https://www.reddit.com/r/example/comments/abc/clip/"),
    ],
)
def test_unverified_playback_metadata_is_not_a_download_grant(site, url):
    """Synthetic negative controls, not evidence of live platform support."""
    client = Mock()
    client.extract_info.return_value = {
        "extractor": site,
        "id": "123",
        "duration": 30,
        "webpage_url": url,
        "url": "https://example.org/preview.mp4",
        "ext": "mp4",
        "protocol": "https",
    }
    with pytest.raises(Rejected, match="visibility_unverified"):
        pipeline.resolve(client, url)
    client.extract_info.assert_called_once()
    client.urlopen.assert_not_called()
