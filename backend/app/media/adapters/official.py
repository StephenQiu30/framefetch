"""Keep unverified social posts out of unrestricted extractor fallback."""

from typing import Never
from urllib.parse import urlsplit

from app.media.contracts import Rejected
from app.media.social import X_HOSTS, x_post


class OfficialOnly:
    """No approved application download evidence for these entrances."""

    def resolve(self, url: str) -> Never:
        host = (urlsplit(url).hostname or "").rstrip(".")
        if host in X_HOSTS:
            x_post(url)
        # A platform's in-app Save button is not an application grant.
        raise Rejected("visibility_unverified")
