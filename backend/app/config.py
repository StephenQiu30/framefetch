"""Configuration shared by the API, relay and worker."""

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Local defaults use the loopback PostgreSQL port."""

    model_config = SettingsConfigDict(env_file=".env")
    db_host: str = "127.0.0.1:15439"
    postgres_password: str
    kafka: str = "kafka:9092"
    s3_url: str = "http://minio:9000"
    minio_root_password: str
    allow_fake_dns: bool = False
    max_bytes: int = 512 * 1024**2
    timeout_seconds: int = 600
    max_retries: int = 2


settings = Settings()
TOPIC = "framefetch.download"
