"""Synthetic inputs for the real extractors and downloaders. No site access."""

import io
import subprocess
from pathlib import Path

from yt_dlp.extractor.youtube import _video as yt
from yt_dlp.networking import Response
from yt_dlp.networking.exceptions import HTTPError

YOUTUBE = "https://www.youtube.com/watch?v=QA000000001"
DOUYIN = "https://www.douyin.com/video/123"
BASE = "https://media.example.org/"
STALE = "https://other.example.org/same.mp4?expire=1000000000"
FULL = BASE + "full.mp4"
VIDEO = BASE + "video.mp4"
AUDIO = BASE + "audio.m4a"
DAMAGED = BASE + "short.mp4"
PLAYLIST = BASE + "vod.m3u8"
LIMIT = 1024 * 1024


def make_media(folder: Path) -> dict[str, bytes]:
    """Make a four-second counter with one visible tick per frame and a tone."""
    for args in (
        (
            "-f lavfi -i testsrc=s=160x96:r=10:d=4:decimals=1 "
            "-f lavfi -i sine=f=440:b=2:r=48000:d=4 "
            "-c:v libx264 -pix_fmt yuv420p -threads 1 -g 10 -bf 0 "
            "-sc_threshold 0 -c:a aac -movflags +faststart full.mp4"
        ),
        (
            "-i full.mp4 -map 0:v -c copy video.mp4 -map 0:a -c copy audio.m4a "
            "-t 1 -s 320x192 -c:v libx264 -c:a copy short.mp4 "
            "-c copy -f hls -hls_time 1 -hls_playlist_type vod vod.m3u8"
        ),
    ):
        subprocess.run(
            ["ffmpeg", "-v", "error", "-nostdin", *args.split()],
            cwd=folder,
            check=True,
        )
    return {
        BASE + file.name: file.read_bytes()
        for file in folder.iterdir()
        if file.suffix in {".mp4", ".m4a", ".m3u8", ".ts"}
    }


def response(files: dict[str, bytes], url: str) -> Response:
    """Answer only predeclared anonymous test media requests."""
    if url not in files:
        raise HTTPError(Response(io.BytesIO(), url, {}, status=404))
    body = files[url]
    return Response(io.BytesIO(body), url, {"Content-Length": str(len(body))})


def youtube_page(key: str, case: str, *, full_size: int | None = None) -> tuple:
    """Start at player data so yt-dlp still classifies and ranks every stream."""
    audio = {"id": "en.0", "displayName": "English original"}
    full = {
        "itag": 18,
        "width": 160,
        "height": 96,
        "fps": 10,
        "url": FULL,
        "approxDurationMs": "4000",
        "quality": "small",
        "audioTrack": audio,
        "mimeType": 'video/mp4; codecs="avc1.42001E, mp4a.40.2"',
    }
    if full_size is not None:
        full["contentLength"] = str(full_size)
    video = {
        "itag": 136,
        "width": 160,
        "height": 96,
        "fps": 10,
        "url": VIDEO,
        "quality": "small",
        "mimeType": 'video/mp4; codecs="avc1.42001E"',
    }
    sound = {
        "itag": 140,
        "audioTrack": audio,
        "url": AUDIO,
        "mimeType": 'audio/mp4; codecs="mp4a.40.2"',
    }
    damaged = dict(
        full,
        itag=22,
        width=320,
        height=192,
        approxDurationMs="4000" if case == "unmarked" else "1000",
        url=DAMAGED,
    )
    stream = {
        yt.STREAMING_DATA_CLIENT_NAME: "tv",
        yt.STREAMING_DATA_FETCH_GVS_PO_TOKEN: lambda **_: None,
        yt.STREAMING_DATA_IS_PREMIUM_SUBSCRIBER: False,
        yt.STREAMING_DATA_PLAYER_TOKEN_PROVIDED: False,
        yt.STREAMING_DATA_AVAILABLE_AT_TIMESTAMP: 0,
        yt.STREAMING_DATA_INNERTUBE_CONTEXT: {
            "client": {"clientName": "TVHTML5"}
        },
    }
    if case == "split":
        stream["adaptiveFormats"] = [video, sound]
    elif case == "playlist":
        stream["hlsManifestUrl"] = PLAYLIST
    elif case in ("damaged", "unmarked"):
        stream["formats"] = [full, damaged]
    elif case == "full":
        stream["formats"] = [full]
    elif case == "empty":
        stream["formats"] = []
    else:
        raise ValueError(case)
    player = {
        "videoDetails": {
            "videoId": key,
            "title": "Counter",
            "lengthSeconds": "4",
            "isPrivate": False,
            "isLiveContent": False,
        },
        "microformat": {
            "playerMicroformatRenderer": {
                "isUnlisted": False,
                "isFamilySafe": True,
            }
        },
        "playabilityStatus": {"status": "OK"},
        "streamingData": stream,
    }
    return "", {}, {"contents": {}}, False, [player], {}


def douyin_detail(size: int, key: str = "123") -> dict:
    """One file with two hosts and a separate, higher-quality playback entry."""
    return {
        "aweme_id": key,
        "desc": "Counter",
        "status": {"private_status": 0},
        "video_control": {"allow_download": True},
        "video": {
            "duration": 4000,
            "width": 160,
            "height": 96,
            "play_addr": {
                "url_list": [BASE + "play.mp4"],
                "width": 1920,
                "height": 1080,
            },
            "download_addr": {
                "width": 160,
                "height": 96,
                "uri": "video123",
                "data_size": size,
                "url_list": [FULL, STALE],
            },
        },
    }
