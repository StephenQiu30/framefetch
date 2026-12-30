"""Common state held by concrete async repositories."""

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.services.identifiers import DEFAULT_STORAGE_BUCKET
from app.services.quotas import QuotaPolicy


class RepositoryBase:
    def __init__(
        self,
        sessions: async_sessionmaker[AsyncSession],
        *,
        quota_policy: QuotaPolicy | None = None,
    ) -> None:
        self._sessions = sessions
        self._quota_policy = quota_policy or QuotaPolicy()


class StorageRepositoryBase(RepositoryBase):
    """Bind object references to the configured bucket, without holding credentials."""

    def __init__(
        self,
        sessions: async_sessionmaker[AsyncSession],
        *,
        bucket: str = DEFAULT_STORAGE_BUCKET,
        quota_policy: QuotaPolicy | None = None,
    ) -> None:
        super().__init__(sessions, quota_policy=quota_policy)
        self._bucket = bucket
