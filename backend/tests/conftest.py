"""Database fixtures never publish test messages to a running relay."""

import pytest
from sqlalchemy.orm import sessionmaker

from app.db.session import engine
from app.routers import pairing as pairing_router
from app.services import tasks


@pytest.fixture
def session(monkeypatch):
    """Never expose fixture messages to a running relay."""
    with engine().connect() as conn:
        tx = conn.begin()
        sessions = sessionmaker(
            conn,
            expire_on_commit=False,
            join_transaction_mode="create_savepoint",
        )
        monkeypatch.setattr(tasks, "sessions", lambda: sessions)
        monkeypatch.setattr(pairing_router, "sessions", lambda: sessions)
        try:
            yield sessions
        finally:
            tx.rollback()
