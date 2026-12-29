"""Offline conversion of provider credentials. Preflight is read-only by default."""

from __future__ import annotations

import argparse
import asyncio
import sys

from app.core.config import Settings
from app.core.db import create_engine, create_session_factory
from app.core.security.ai_provider_cipher import (
    FernetAiProviderSecretCipher,
    provider_cipher,
)
from app.core.security.url_cipher import URLCipher
from app.models.ai_provider import AiProviderProfileRow
from app.models.analysis import AnalysisJobRow
from app.models.analysis_run import AnalysisRunRow, AnalysisStepResultRow
from app.services.analysis.rules.enums import AnalysisStatus
from sqlalchemy import or_, select, text
from sqlalchemy.ext.asyncio import AsyncEngine


class ConversionBlocked(ValueError):
    """Only fixed, non-sensitive reasons may reach the console."""


async def rekey_profiles(
    engine: AsyncEngine, settings: Settings, *, apply: bool = False
) -> int:
    target = provider_cipher(settings.ai_provider_encryption_key)
    if target is None or target.key_id == settings.url_encryption_key_id:
        raise ConversionBlocked("a separate provider key and identifier are required")
    source = FernetAiProviderSecretCipher(
        URLCipher(settings.url_encryption_key.get_secret_value().encode()),
        key_id=settings.url_encryption_key_id,
    )
    active = (AnalysisStatus.QUEUED, AnalysisStatus.RUNNING, AnalysisStatus.RETRY_WAIT)
    count = 0
    async with create_session_factory(engine).begin() as session:
        if apply:
            # Refuse concurrent writers rather than waiting in a maintenance queue.
            await session.execute(
                text(
                    "LOCK TABLE analysis_jobs, analysis_runs, analysis_step_results, "
                    "ai_provider_profiles IN SHARE ROW EXCLUSIVE MODE NOWAIT"
                )
            )
        else:
            await session.execute(
                text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
            )
        in_flight = await session.scalar(
            select(
                or_(
                    select(AnalysisJobRow.id)
                    .where(AnalysisJobRow.status.in_(active))
                    .exists(),
                    select(AnalysisRunRow.id)
                    .where(AnalysisRunRow.status.in_(active))
                    .exists(),
                    select(AnalysisStepResultRow.run_id)
                    .where(AnalysisStepResultRow.status == "started")
                    .exists(),
                )
            )
        )
        rows = await session.scalars(
            select(AiProviderProfileRow).order_by(AiProviderProfileRow.key)
        )
        for row in rows:
            key_id, encrypted = row.credential_key_id, row.credential_ciphertext
            if not key_id or not encrypted:
                raise ConversionBlocked("missing credential data")
            if key_id == target.key_id:
                target.decrypt(row.key, encrypted, key_id)
                continue
            secret = source.decrypt(row.key, encrypted, key_id)
            if in_flight:
                raise ConversionBlocked(
                    "analysis is in flight or has an unknown outcome"
                )
            if apply:
                converted = target.encrypt(row.key, secret)
                if target.decrypt(row.key, converted, target.key_id) != secret:
                    raise ConversionBlocked("credential validation failed")
                row.credential_ciphertext = converted
                row.credential_key_id = target.key_id
            count += 1
    return count


async def _run(apply: bool) -> int:
    settings = Settings(service_role="api")
    engine = create_engine(settings.database_url)
    try:
        return await rekey_profiles(engine, settings, apply=apply)
    finally:
        await engine.dispose()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--apply", action="store_true", help="convert existing profiles"
    )
    args = parser.parse_args()
    try:
        count = asyncio.run(_run(args.apply))
    except ConversionBlocked as exc:
        print(f"conversion blocked: {exc}", file=sys.stderr)
        return 1
    except Exception as exc:
        # Validation and database errors can contain settings or SQL parameters.
        print(f"conversion failed: {type(exc).__name__}", file=sys.stderr)
        return 1
    print(f"{'converted' if args.apply else 'pending'} profiles: {count}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
