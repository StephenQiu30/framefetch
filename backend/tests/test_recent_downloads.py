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
    assert [row["id"] for row in rows] == ids[:0:-1]
    assert all(
        set(row) == {"id", "accepted_at", "status", "platform"} for row in rows
    )
    assert all(row["platform"] == "YouTube" for row in rows)
