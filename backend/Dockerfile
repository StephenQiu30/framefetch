FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /backend
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
ENV PATH="/backend/.venv/bin:$PATH" PYTHONDONTWRITEBYTECODE=1
COPY app app
COPY alembic.ini .
COPY migrations migrations
USER 10001:10001
