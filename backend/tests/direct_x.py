"""Offline X file evidence, isolated from every registered adapter."""

from dataclasses import dataclass, field

from direct_samples import BASE, FULL

from app.media.adapters.common import describe
from app.media.adapters.official import original_video
from app.media.contracts import MediaInfo, Rejected
from app.media.social import x_target


@dataclass
class OfflinePost:
    """Pair an original attachment with a separately supplied test file."""

    post: dict
    media: list[dict]
    order: tuple[str, ...] | None
    files: dict[tuple[str, str], str]
    errors: list[dict] = field(default_factory=list)
    # Explicit test preconditions only, never inferred from a post or variant.
    application_allowed: bool = False
    withdrawal_supported: bool = False
    resource_limit: int = 0
    resources_read: int = field(default=0, init=False)

    def lookup(self, post_id: str) -> dict:
        """Simulate the post and its media expansion in one response."""
        return {
            "data": self.post,
            "includes": {"media": self.media},
            "errors": self.errors,
        }

    def resolve(self, url: str) -> MediaInfo:
        post_id, _ = x_target(url)
        if not (
            self.application_allowed
            and self.withdrawal_supported
            and self.resource_limit > 0
            and any(owner == post_id for owner, _ in self.files)
        ):
            raise Rejected("visibility_unverified")
        try:
            response = self.lookup(post_id)
        except TimeoutError:
            # An unknown cost must not become a retryable transport failure.
            raise Rejected("resolve_failed") from None
        self.resources_read += 1 + len(
            {item["media_key"] for item in response["includes"]["media"]}
        )
        if self.resources_read > self.resource_limit:
            raise Rejected("visibility_unverified")
        key = original_video(url, response, verified_order=self.order)
        file = self.files.get((post_id, key))
        if not file:
            raise Rejected("visibility_unverified")
        media = next(
            item
            for item in response["includes"]["media"]
            if item["media_key"] == key
        )
        if (
            type(media.get("duration_ms")) is not int
            or media["duration_ms"] <= 0
        ):
            raise Rejected("duration_unverified")
        if not any(
            v.get("content_type") == "video/mp4" and v.get("url") == file
            for v in media.get("variants", [])
        ):
            raise Rejected("visibility_unverified")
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
        "variants": [
            {"url": BASE + "playback.mp4", "content_type": "video/mp4"},
            {"url": FULL, "content_type": "video/mp4"},
        ],
    }
    return OfflinePost(
        application_allowed=True,
        withdrawal_supported=True,
        resource_limit=10,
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
