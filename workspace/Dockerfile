# syntax=docker/dockerfile:1
FROM node:24.22.2-bookworm-slim@sha256:c86ecead9e55a5210ac1727de38a4ca840bf03dcaf34dc9749addbf383b1920c AS dependencies
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY package.json ./
# Use pnpm's native Linux package on this glibc image. No bootstrap install scripts.
RUN --mount=type=cache,target=/root/.npm \
    version="$(node -p 'require("./package.json").packageManager.split("@")[1]')" \
    && package="@pnpm/exe.linux-$(node -p process.arch)" \
    && npm install --global --ignore-scripts --prefer-offline --no-audit --no-fund "$package@$version" \
    && ln -s "$(npm root --global)/$package/pnpm" /usr/local/bin/pnpm
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=framefetch-workspace-pnpm,target=/pnpm/store \
    --mount=type=cache,id=framefetch-workspace-meta,target=/root/.cache/pnpm \
    pnpm install --store-dir /pnpm/store --prefer-offline --frozen-lockfile

FROM dependencies AS build
COPY . .
RUN pnpm build

FROM node:24.22.2-bookworm-slim@sha256:c86ecead9e55a5210ac1727de38a4ca840bf03dcaf34dc9749addbf383b1920c AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
