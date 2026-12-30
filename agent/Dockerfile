FROM node:24.18.0-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    apt-get -o Acquire::Retries=4 update \
    && apt-get -o Acquire::Retries=4 install -y --no-install-recommends openssl ca-certificates
COPY prisma ./prisma
RUN --mount=type=cache,target=/root/.cache/prisma ./node_modules/.bin/prisma generate
COPY tsconfig.json ./
COPY src ./src
RUN --network=none ./node_modules/.bin/tsc && npm prune --offline --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24.18.0-bookworm-slim
WORKDIR /app
RUN install -d -m 0700 -o 10001 -g 10001 /run/framefetch && touch /run/framefetch/.gateway
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER 10001:10001
CMD ["node","dist/gateway.main.js"]
