"""Typed application settings. Each process loads only the groups it needs."""

import os
from functools import cache
from pathlib import Path
from typing import Literal

from dotenv import dotenv_values
from pydantic import Field, HttpUrl, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    """Resolve the root dotenv file independently of the working directory."""

    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        extra="ignore",
        hide_input_in_errors=True,
        str_strip_whitespace=True,
        str_min_length=1,
    )


class DatabaseSettings(Settings):
    """Database connection shared by all service processes."""

    postgres_db: str
    postgres_user: str
    postgres_password: SecretStr = Field(min_length=1)
    db_host: str
    postgres_port: int = Field(ge=1, le=65535)


class BrokerSettings(Settings):
    """Relay and worker must agree on the topic and broker."""

    kafka: str
    kafka_topic: str = Field(pattern=r"^[a-zA-Z0-9._-]+$", max_length=249)


class StorageSettings(Settings):
    """Only the API and worker access private objects."""

    s3_url: HttpUrl
    minio_root_user: str
    minio_root_password: SecretStr = Field(min_length=8)
    minio_bucket: str


class Limits(Settings):
    """Local execution and retry limits for the worker."""

    max_bytes: int = Field(gt=0)
    timeout_seconds: int = Field(gt=0)
    max_retries: int = Field(ge=0)
    allow_fake_dns: bool = False


@cache
def limits() -> Limits:
    """Keep a consistent retry budget throughout the worker lifetime."""
    return Limits()


class HostSettings(Settings):
    """Local port exposed by Compose."""

    api_port: int = Field(ge=1, le=65535)
    pairing_enabled: bool = False
    media_image_target: Literal["standard", "youtube"] = "standard"


def check_environment() -> None:
    """Validate the local Compose inputs without displaying secrets."""
    if not ENV_FILE.is_file():
        raise SystemExit("Missing root .env")
    conflicts = [
        key
        for key, value in dotenv_values(ENV_FILE).items()
        if key in os.environ and os.environ[key] != value
    ]
    if conflicts:
        raise SystemExit(
            "Conflicting environment variables: " + ", ".join(conflicts)
        )
    DatabaseSettings()
    StorageSettings()
    BrokerSettings()
    Limits()
    HostSettings()


if __name__ == "__main__":
    check_environment()
