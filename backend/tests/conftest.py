"""Isolated database and media fixtures."""

import socket

import pytest
from direct_samples import make_media, response
from sqlalchemy.orm import sessionmaker
from yt_dlp import YoutubeDL

from app.downloads import service as tasks
from app.media.adapters import youtube
from app.pairing import router as pairing_router
from app.shared.db import engine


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


@pytest.fixture(scope="session")
def media(tmp_path_factory):
    return make_media(tmp_path_factory.mktemp("counter"))


@pytest.fixture
def offline(monkeypatch, media):
    """Deny external connections even if a requested test response is missing."""
    files = media.copy()
    calls = []

    def local(_self, req):
        url = req if isinstance(req, str) else req.url
        calls.append(url)
        return response(files, url)

    def deny(*_args, **_kwargs):
        pytest.fail("unexpected network access")

    monkeypatch.setattr(socket, "getaddrinfo", deny)
    monkeypatch.setattr(socket.socket, "connect", deny)
    monkeypatch.setattr(YoutubeDL, "urlopen", local)
    monkeypatch.setattr(youtube, "runtime_ready", lambda _: True)
    return files, calls
