"""Exercise the X single-response contract without a platform client."""

from unittest.mock import Mock

import pytest
from direct_samples import FULL, LIMIT
from direct_x import OfflinePost, sample_post

from app.media import adapters, pipeline
from app.media.adapters.official import original_video
from app.media.contracts import Rejected

URL = "https://x.com/i/web/status/341"


@pytest.fixture
def post(monkeypatch, offline):
    post = sample_post("341")
    post.lookup = Mock(wraps=post.lookup)
    sites = adapters.registry(Mock())
    sites.adapters["twitter"] = post
    monkeypatch.setattr(adapters, "registry", lambda _: sites)
    return post


@pytest.mark.parametrize(
    "field,value",
    [
        ("application_allowed", False),
        ("withdrawal_supported", False),
        ("resource_limit", 0),
        ("files", {}),
    ],
)
def test_unapproved_read_never_runs(post, offline, tmp_path, field, value):
    setattr(post, field, value)
    result = pipeline.process(URL, tmp_path / "out.mp4", LIMIT)
    assert result == {"stage": "resolve", "error": "visibility_unverified"}
    post.lookup.assert_not_called()
    assert not offline[1]


def test_post_and_three_media_are_four_reads_with_one_file(
    post, offline, tmp_path
):
    files, calls = offline
    post.resource_limit = 4
    path = tmp_path / "out.mp4"
    plan = pipeline.process(URL, path, LIMIT)
    post.lookup.assert_called_once_with("341")
    assert post.resources_read == 4
    assert pipeline.process(plan, path, LIMIT)["duration"] == 4
    assert path.read_bytes() == files[FULL] and calls == [FULL]
    post.lookup.assert_called_once()


@pytest.mark.parametrize(
    "fault,reason",
    [
        ("partial", "visibility_unverified"),
        ("withheld", "content_protected"),
        ("exceeded", "visibility_unverified"),
        ("playback", "visibility_unverified"),
        ("duration", "duration_unverified"),
        ("unknown_charge", "resolve_failed"),
    ],
)
def test_incomplete_lookup_cannot_request_a_file_or_retry(
    post, offline, tmp_path, fault, reason
):
    if fault == "partial":
        post.errors.append({"detail": "private-sentinel"})
    elif fault == "withheld":
        post.post["withheld"] = {"country_codes": ["XX"]}
    elif fault == "exceeded":
        post.resource_limit = 3
    elif fault == "playback":
        post.media[1]["variants"] = [
            {"url": FULL, "content_type": "application/x-mpegURL"}
        ]
    elif fault == "duration":
        del post.media[1]["duration_ms"]
    elif fault == "unknown_charge":
        post.lookup.side_effect = TimeoutError("private-sentinel")
    assert pipeline.process(URL, tmp_path / "out.mp4", LIMIT) == {
        "stage": "resolve",
        "error": reason,
    }
    post.lookup.assert_called_once_with("341")
    assert not offline[1]


@pytest.mark.parametrize(
    "includes", [None, {}, {"media": None}, {"media": [None]}]
)
def test_missing_or_malformed_expansion_is_rejected(includes):
    with pytest.raises(Rejected):
        original_video(
            URL, {"data": sample_post("341").post, "includes": includes}
        )


def test_withdrawal_before_projection_does_not_fetch_the_file(
    post, offline, tmp_path
):
    def withdraw(post_id):
        response = OfflinePost.lookup(post, post_id)
        post.files.clear()
        return response

    post.lookup.side_effect = withdraw
    assert pipeline.process(URL, tmp_path / "out.mp4", LIMIT) == {
        "stage": "resolve",
        "error": "visibility_unverified",
    }
    post.lookup.assert_called_once_with("341")
    assert not offline[1]
