# syntax=docker/dockerfile:1.7

FROM node:24-bookworm-slim@sha256:0e0ff40c39bc087845bfb27465a0df4ea419520094bc35842ff83dd8cbe6f9b6 AS node-runtime

FROM python:3.12-slim-bookworm@sha256:392307d22300de8b5986851a12d9176dfc0fc073e65bf6523ebd7dcbeb23564e AS backend-builder

ARG UV_VERSION=0.11.32
ENV UV_COMPILE_BYTECODE=0 UV_LINK_MODE=copy
WORKDIR /app/backend
RUN --mount=type=cache,target=/root/.cache/pip pip install "uv==${UV_VERSION}"
ENV UV_CONCURRENT_DOWNLOADS=3 UV_HTTP_TIMEOUT=180 UV_HTTP_RETRIES=5
COPY --link pyproject.toml uv.lock README.md ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-install-project

FROM backend-builder AS runner-builder
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --group runner --no-install-project

FROM python:3.12-slim-bookworm@sha256:392307d22300de8b5986851a12d9176dfc0fc073e65bf6523ebd7dcbeb23564e AS python-base
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/app/backend/.venv/bin:${PATH}"
WORKDIR /app/backend
RUN useradd --create-home --uid 10001 appuser \
    && chown -R appuser:appuser /app \
    && install -d -o 10001 -g 10001 -m 0700 /work

FROM python-base AS media-tools
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    rm -f /etc/apt/apt.conf.d/docker-clean \
    && sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources \
    && apt-get -o Acquire::Retries=5 update \
    && apt-get -o Acquire::Retries=5 install --no-install-recommends -y \
        ca-certificates ffmpeg libstdc++6
COPY --link --from=node-runtime /usr/local/bin/node /usr/local/bin/node

FROM media-tools AS session-runner
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright
COPY --link --from=runner-builder --chown=10001:10001 /app/backend/.venv ./.venv
# Install the pinned browser before copying source so edits reuse this layer.
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    apt-get -o Acquire::Retries=5 update \
    && apt-get -o Acquire::Retries=5 install --no-install-recommends -y xauth \
    && python -m playwright install-deps chromium
ARG TARGETARCH
RUN --mount=type=cache,id=framefetch-playwright-${TARGETARCH},target=/var/cache/playwright,sharing=locked \
    PLAYWRIGHT_BROWSERS_PATH=/var/cache/playwright PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT=180000 \
        python -m playwright install --no-shell chromium \
    && cp -a /var/cache/playwright /opt/playwright \
    && chmod -R a+rX /opt/playwright \
    && install -d -o 10001 -g 10001 -m 0700 /var/lib/framefetch-browser
COPY --link --chmod=0755 app/workers/runner/wpc-chromium.sh /usr/local/bin/framefetch-wpc-chromium
# Isolated extractors cannot write into site-packages. Compile only their
# engine once, outside the application layer and without loading any plugins.
RUN --network=none set -- .venv/lib/python*/site-packages/yt_dlp \
    && test -d "$1" && python -m compileall -q "$1"
COPY --link --chown=10001:10001 app ./app
# External extractors start in private task directories with a clean environment.
# Install the project after Chromium so source edits keep the browser layer.
RUN --mount=type=bind,from=runner-builder,source=/usr/local/bin/uv,target=/usr/local/bin/uv \
    --mount=type=bind,source=pyproject.toml,target=pyproject.toml \
    --mount=type=bind,source=uv.lock,target=uv.lock \
    --mount=type=bind,source=README.md,target=README.md \
    --mount=type=cache,target=/root/.cache/uv \
    UV_LINK_MODE=copy UV_HTTP_RETRIES=5 uv sync --frozen --no-dev --group runner
USER appuser
RUN --network=none python -I -c "import app.workers.runner.youtube_proof"
EXPOSE 19100
CMD ["python", "-m", "uvicorn", "app.workers.runner.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "19100", "--no-access-log"]

FROM media-tools AS media-worker
COPY --link --from=backend-builder --chown=10001:10001 /app/backend/.venv ./.venv
COPY --link --chown=10001:10001 app ./app
USER appuser
CMD ["python", "-m", "app.workers.main"]

FROM python-base AS runtime
COPY --link --from=backend-builder --chown=10001:10001 /app/backend/.venv ./.venv
COPY --link --chown=10001:10001 app ./app
COPY --link --chown=10001:10001 sql ./sql
USER appuser
EXPOSE 8111
CMD ["python", "-m", "app.main"]
