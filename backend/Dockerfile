FROM python:3.12-slim AS base
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /backend
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
ENV PATH="/backend/.venv/bin:$PATH" PYTHONDONTWRITEBYTECODE=1
# Opt-in image. Build with the same locked extractor as the standard image.
FROM base AS youtube
COPY --from=denoland/deno:bin-2.9.9@sha256:74bca2de49326b26819757c96ba4f88a1dc38e4e63e02793a34891a5f5e704b9 /deno /usr/local/bin/deno
RUN uv sync --frozen --no-dev --extra youtube
COPY app app
USER 10001:10001

FROM base AS standard
COPY app app
USER 10001:10001
