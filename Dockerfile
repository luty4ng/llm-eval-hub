# Stage 1: Build React + Vite frontend
FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY frontend/ ./
RUN npm run build

# Stage 2: Build Rust backend (edition 2024, bundled SQLite)
FROM rust:1-bookworm AS backend-builder
WORKDIR /app/backend

COPY backend/Cargo.toml backend/Cargo.lock ./
COPY backend/migrations ./migrations
RUN sed -i 's/\r$//' migrations/*.sql
COPY backend/src ./src

RUN cargo build --release --locked

# Stage 3: Minimal runtime image
FROM debian:bookworm-slim AS runtime
ARG APP_RELEASE_TAG=dev
ARG APP_REVISION=unknown
LABEL org.opencontainers.image.version=$APP_RELEASE_TAG \
      org.opencontainers.image.revision=$APP_REVISION

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -g 1000 app \
    && useradd -u 1000 -g 1000 -m -s /usr/sbin/nologin app \
    && mkdir -p /data /app/dist \
    && chown -R 1000:1000 /data /app

COPY --from=backend-builder /app/backend/target/release/game-dev-eval-hub /usr/local/bin/llm-eval-hub
COPY --from=frontend-builder /app/frontend/dist /app/dist

ENV HOST=0.0.0.0 \
    PORT=8080 \
    DATA_DIR=/data \
    FRONTEND_DIR=/app/dist \
    APP_RELEASE_TAG=${APP_RELEASE_TAG} \
    APP_REVISION=${APP_REVISION} \
    RUST_LOG=info

USER 1000:1000
WORKDIR /app
EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8080/api/health || exit 1

ENTRYPOINT ["/usr/local/bin/llm-eval-hub"]
