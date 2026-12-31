"""Offline X file evidence, isolated from every registered adapter."""

from dataclasses import dataclass

from direct_samples import BASE, FULL

from app.media.adapters.common import describe
from app.media.adapters.official import original_video
from app.media.contracts import MediaInfo, Rejected


@dataclass
class OfflinePost:
    """Pair an original attachment with a separately supplied test file."""

    post: dict
    media: list[dict]
    order: tuple[str, ...] | None
    files: dict[tuple[str, str], str]

    def resolve(self, url: str) -> MediaInfo:
        key = original_video(
            url, self.post, self.media, verified_order=self.order
        )
        post_id = self.post["id"]
        file = self.files.get((post_id, key))
        if not file:
            raise Rejected("visibility_unverified")
        media = next(item for item in self.media if item["media_key"] == key)
        return describe(
            {
                "extractor": "twitter",
                "formats": [{"url": file, "ext": "mp4", "protocol": "https"}],
            },
            work=f"twitter:{post_id}:{key}",
            duration=media["duration_ms"] / 1000,
            duration_source="test_media",
            public_evidence="test_file",
        )


def sample_post(post_id: str) -> OfflinePost:
    """Use shuffled expansions and a same-length video on a quoted post."""
    video = {
        "type": "video",
        "duration_ms": 4000,
        "variants": [{"url": BASE + "playback.mp4"}],
    }
    return OfflinePost(
        post={
            "id": post_id,
            "attachments": {"media_keys": ["photo", "clip"]},
            "referenced_tweets": [{"type": "quoted", "id": "999"}],
        },
        media=[
            dict(video, media_key="quoted"),
            dict(video, media_key="clip"),
            {"media_key": "photo", "type": "photo"},
        ],
        order=("photo", "clip"),
        files={(post_id, "clip"): FULL, ("999", "quoted"): BASE + "wrong.mp4"},
    )
