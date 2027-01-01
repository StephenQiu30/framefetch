"""Private MinIO I/O with exclusively server-generated keys."""

import hashlib
from contextlib import closing
from functools import lru_cache
from pathlib import Path
from typing import Any

import boto3
from boto3.exceptions import S3UploadFailedError
from botocore.client import BaseClient
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from botocore.response import StreamingBody

from app.config import StorageSettings


@lru_cache
def settings() -> StorageSettings:
    """Validate storage credentials before starting the API or worker."""
    return StorageSettings()  # pyright: ignore[reportCallIssue]


class StorageError(Exception):
    """The object store could not complete the requested operation."""


@lru_cache
def client() -> BaseClient:
    """Connect to the local S3-compatible store."""
    return boto3.client(
        "s3",
        endpoint_url=str(settings().s3_url),
        aws_access_key_id=settings().minio_root_user,
        aws_secret_access_key=settings().minio_root_password.get_secret_value(),
        region_name="us-east-1",
        config=Config(
            connect_timeout=5, read_timeout=60, retries={"max_attempts": 1}
        ),
    )


@lru_cache
def _ensure_bucket() -> None:
    """Only the writer provisions the private destination."""
    s3: Any = client()
    try:
        s3.create_bucket(Bucket=settings().minio_bucket)
    except s3.exceptions.BucketAlreadyOwnedByYou:
        pass


def read(key: str, byte_range: str | None = None) -> StreamingBody:
    """Stream an object without exposing credentials."""
    try:
        s3: Any = client()
        options = {"Range": byte_range} if byte_range else {}
        return s3.get_object(
            Bucket=settings().minio_bucket, Key=key, **options
        )["Body"]
    except (BotoCoreError, ClientError, OSError) as exc:
        raise StorageError from exc


def read_chunk(key: str, limit: int) -> bytes:
    """Keep a failed streaming read in the same error domain as a failed GET."""
    try:
        with closing(read(key)) as body:
            return body.read(limit)
    except (BotoCoreError, ClientError, OSError) as exc:
        raise StorageError from exc


def put_chunk(key: str, data: bytes) -> None:
    """Persist one bounded, unverified chunk outside the delivery path."""
    try:
        _ensure_bucket()
        s3: Any = client()
        s3.put_object(
            Bucket=settings().minio_bucket,
            Key=key,
            Body=data,
            ContentType="application/octet-stream",
        )
    except (BotoCoreError, ClientError, OSError) as exc:
        raise StorageError from exc


def discard(keys: list[str]) -> None:
    """Delete exactly the specified objects. Repeating cleanup is safe."""
    s3: Any = client()
    try:
        for start in range(0, len(keys), 1000):
            result = s3.delete_objects(
                Bucket=settings().minio_bucket,
                Delete={
                    "Objects": [{"Key": k} for k in keys[start : start + 1000]],
                    "Quiet": True,
                },
            )
            if result.get("Errors"):
                raise StorageError
    except s3.exceptions.NoSuchBucket:
        return
    except (BotoCoreError, ClientError, OSError) as exc:
        raise StorageError from exc


def store(path: Path, key: str) -> dict[str, Any]:
    """Report independent measurements from an actual object read."""
    try:
        _ensure_bucket()
        s3: Any = client()
        s3.upload_file(
            str(path),
            settings().minio_bucket,
            key,
            ExtraArgs={"ContentType": "video/mp4"},
        )
        digest = hashlib.sha256()
        size = 0
        with closing(read(key)) as stream:
            for chunk in stream.iter_chunks(1024**2):
                size += len(chunk)
                digest.update(chunk)
        return {
            "key": key,
            "stored_size": size,
            "stored_sha256": digest.hexdigest(),
        }
    except (BotoCoreError, ClientError, OSError, S3UploadFailedError) as exc:
        raise StorageError from exc
