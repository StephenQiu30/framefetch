from __future__ import annotations

from datetime import datetime
from uuid import UUID

from app.repositories.repository_base import StorageRepositoryBase
from app.repositories.storage_files.cleanup_reports import cleanup_reports
from app.repositories.storage_files.cleanup_sources import (
    cleanup_documents,
    cleanup_videos,
)
from app.repositories.storage_files.delete import DeleteArtifacts, delete_stored_file
from app.repositories.storage_files.queries import list_stored_files
from app.services.storage_files.models import (
    StorageCleanupResult,
    StoredFileCategory,
    StoredFilePage,
)
from app.services.storage_files.ports import DeleteStoredObject


class SqlAlchemyStorageFileRepository(StorageRepositoryBase):
    async def list_files(self, *, page: int, page_size: int) -> StoredFilePage:
        return await list_stored_files(self._sessions, page=page, page_size=page_size)

    async def delete_file(
        self,
        *,
        category: StoredFileCategory,
        file_id: UUID,
        now: datetime,
        delete: DeleteStoredObject,
    ) -> None:
        await delete_stored_file(
            self._sessions,
            category=category,
            file_id=file_id,
            now=now,
            delete=DeleteArtifacts(self._bucket, delete),
        )

    async def cleanup_before(
        self,
        cutoff: datetime,
        *,
        now: datetime,
        delete: DeleteStoredObject,
    ) -> StorageCleanupResult:
        totals = [0, 0, 0, 0]
        delete_artifacts = DeleteArtifacts(self._bucket, delete)
        for cleaner in (cleanup_videos, cleanup_documents, cleanup_reports):
            result = await cleaner(self._sessions, cutoff, now, delete_artifacts)
            totals = [left + right for left, right in zip(totals, result, strict=True)]
        return StorageCleanupResult(
            older_than_days=0,
            removed_resources=totals[0],
            removed_objects=totals[1],
            freed_bytes=totals[2],
            failed_resources=totals[3],
        )
