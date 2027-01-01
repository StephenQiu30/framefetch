"""Private history on a dedicated owner's database."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient

from app.downloads import service
from app.downloads.models import Job
from app.main import app
from app.shared.outbox import Event


def test_recent_downloads(session, monkeypatch):
    """Check scope, newest four, retries and the public field allowlist."""
    client = TestClient(app)
    endpoint = "/api/downloads"
    key = "x" * 40
    headers = {"X-Framefetch-History": key}
    monkeypatch.delenv("FRAMEFETCH_SINGLE_OWNER_HISTORY_KEY", raising=False)
    assert client.get(endpoint, headers=headers).status_code == 403
    monkeypatch.setenv("FRAMEFETCH_SINGLE_OWNER_HISTORY_KEY", key)
    assert client.get(endpoint).status_code == 403
    ids = []
    with session.begin() as db:
        start = datetime.now(UTC) + timedelta(days=1)
        for index in range(5):
            job_id = service.create(db, "https://youtu.be/example")
            ids.append(str(job_id))
            db.flush()
            job = db.get(Job, job_id)
            if index != 2:
                job.status = "completed"
                job.result = {
                    "size": 42,
                    "width": 16,
                    "height": 9,
                    "duration": 3,
                    "sha256": "a" * 64,
                    "key": "private",
                    "title": "Example",
                }
            db.get(Event, job.event_id).available = start + timedelta(
                seconds=index
            )
        db.add(
            Event(
                id=uuid4(), job_id=ids[0], available=start + timedelta(days=1)
            )
        )
    response = client.get(endpoint, headers=headers)
    assert response.status_code == 200
    assert "no-store" in response.headers["cache-control"]
    rows = response.json()
    assert [row["id"] for row in rows] == [ids[i] for i in (4, 3, 1, 0)]
    assert all(
        set(row)
        == {
            "id",
            "accepted_at",
            "poster",
            "title",
            "platform",
            "format",
            "result",
        }
        for row in rows
    )
    assert all(
        "key" not in row["result"] and row["format"] == "MP4" for row in rows
    )
    assert all(row["platform"] == "YouTube" for row in rows)
