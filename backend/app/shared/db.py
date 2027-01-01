"""Create connections lazily. No process creates or alters tables."""

from functools import cache

from sqlalchemy import URL, Engine, create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import DatabaseSettings


class Base(DeclarativeBase):
    """Shared SQLAlchemy metadata owned by schema.sql."""


@cache
def engine() -> Engine:
    """Build a connection URL without interpreting special password characters."""
    settings = DatabaseSettings()  # pyright: ignore[reportCallIssue]
    return create_engine(
        URL.create(
            "postgresql+psycopg",
            username=settings.postgres_user,
            password=settings.postgres_password.get_secret_value(),
            host=settings.db_host,
            port=settings.postgres_port,
            database=settings.postgres_db,
        ),
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args={"connect_timeout": 5},
    )


@cache
def sessions() -> sessionmaker[Session]:
    """Share the pool, never the transaction, within a process."""
    return sessionmaker(engine(), expire_on_commit=False)


def check_database() -> None:
    """Reject an incomplete database before serving, publishing or consuming.

    This read-only startup check covers mapped columns, constraints and
    required partial indexes. Compare full schema dumps against a fresh
    instance before switching volumes.
    """
    # Import domain tables lazily so Base.metadata stays decoupled at import.
    from app.downloads.models import Job
    from app.imports.models import VideoImport
    from app.pairing.models import BrowserAction, BrowserPair
    from app.shared.outbox import Event

    with engine().connect() as conn:
        inspector = inspect(conn)
        for model in (Job, Event, BrowserPair, BrowserAction, VideoImport):
            table = model.__table__
            table_name = model.__tablename__
            columns = {c["name"]: c for c in inspector.get_columns(table_name)}
            for column in table.columns:
                actual = columns.get(column.name)
                if (
                    not actual
                    or actual["nullable"] != column.nullable
                    or actual["type"].compile(conn.dialect)
                    != column.type.compile(conn.dialect)
                ):
                    raise RuntimeError(
                        f"Incompatible column: {table_name}.{column.name}"
                    )

        # Use the original PostgreSQL names so existing installations still work.
        required = {
            "downloads_pkey",
            "downloads_check",
            "downloads_check1",
            "downloads_status_check",
            "outbox_pkey",
            "outbox_job_id_fkey",
            "outbox_import_id_fkey",
            "outbox_target",
            "video_imports_pkey",
            "video_imports_result",
            "video_imports_manifest",
            "video_imports_lease",
            "video_imports_complete",
            "browser_pairs_pkey",
            "browser_pairs_digest_key",
            "browser_actions_pkey",
            "browser_actions_pair_id_fkey",
            "browser_actions_job_id_key",
            "browser_actions_job_id_fkey",
        }
        present = conn.scalars(
            text("""
            SELECT conname FROM pg_constraint
            WHERE conrelid IN ('downloads'::regclass, 'outbox'::regclass,
                 'browser_pairs'::regclass, 'browser_actions'::regclass,
                 'video_imports'::regclass)
              AND convalidated
        """)
        )
        missing = required.difference(present)
        if missing:
            raise RuntimeError(f"Missing constraints: {sorted(missing)}")

        if not any(
            index["name"] == "downloads_running_deadline"
            for index in inspector.get_indexes("downloads")
        ):
            raise RuntimeError("Missing downloads running deadline index")
        if not any(
            index["name"] == "outbox_pending_available"
            for index in inspector.get_indexes("outbox")
        ):
            raise RuntimeError("Missing outbox pending available index")
        if not any(
            index["name"] == "video_imports_active" and index["unique"]
            for index in inspector.get_indexes("video_imports")
        ):
            raise RuntimeError("Missing active import index")
        if not any(
            index["name"] == "browser_actions_pending" and index["unique"]
            for index in inspector.get_indexes("browser_actions")
        ):
            raise RuntimeError("Missing unique pending confirmation index")
