"""Keep unverified social posts out of unrestricted extractor fallback."""

from typing import Never
from urllib.parse import urlsplit

from app.media.contracts import Rejected
from app.media.social import X_HOSTS, x_target


def original_video(
    url: str,
    post: dict,
    media: list[dict],
    *,
    verified_order: tuple[str, ...] | None = None,
) -> str:
    """Identify an X attachment offline. Identity alone never permits download."""
    expected, position = x_target(url)
    if post.get("id") != expected:
        raise Rejected("context_changed")
    references = post.get("referenced_tweets", [])
    if not isinstance(references, list) or any(
        not isinstance(ref, dict)
        or ref.get("type") not in ("quoted", "replied_to")
        for ref in references
    ):
        raise Rejected("ambiguous_source")
    attachments = post.get("attachments")
    if not isinstance(attachments, dict):
        raise Rejected("ambiguous_source")
    keys = attachments.get("media_keys")
    if (
        not isinstance(keys, list)
        or not keys
        or not all(isinstance(key, str) and key for key in keys)
        or len(set(keys)) != len(keys)
    ):
        raise Rejected("ambiguous_source")
    # The expansion can be unordered and include other posts' attachments.
    kinds = {}
    for item in media:
        key = item.get("media_key")
        if key in keys:
            if key in kinds or item.get("type") not in (
                "video",
                "photo",
                "animated_gif",
            ):
                raise Rejected("ambiguous_source")
            kinds[key] = item["type"]
    if len(kinds) != len(keys):
        raise Rejected("ambiguous_source")
    if position is not None:
        if tuple(keys) != verified_order or position > len(keys):
            raise Rejected("ambiguous_source")
        keys = [keys[position - 1]]
    videos = [key for key in keys if kinds[key] == "video"]
    if len(videos) != 1:
        raise Rejected("ambiguous_source")
    return videos[0]


class OfficialOnly:
    """No approved application download evidence for these entrances."""

    def resolve(self, url: str) -> Never:
        host = (urlsplit(url).hostname or "").rstrip(".")
        if host in X_HOSTS:
            x_target(url)
        # A platform's in-app Save button is not an application grant.
        raise Rejected("visibility_unverified")
