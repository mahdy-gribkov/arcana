# Dockerfiles

Base image tags below exist as of November 2026; check the current supported versions of each runtime before copying.

## Contents
- Go: static binary on distroless or scratch
- Node.js
- Python with uv
- Python with pip
- .dockerignore
- BuildKit secrets and cache mounts
- Health checks
- Review checklist

## Go: static binary on distroless or scratch

```dockerfile
# syntax=docker/dockerfile:1
FROM golang:1.27 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY . .
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/server ./cmd/server

FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=build /out/server /server
EXPOSE 8080
ENTRYPOINT ["/server"]
```

`distroless/static:nonroot` includes CA certificates, time zone data and a non-root user. With `scratch` instead, copy
`/etc/ssl/certs/ca-certificates.crt` from the build stage and set `USER 65532:65532` yourself.

## Node.js

The two-stage image in `../SKILL.md` covers most apps. For a distroless runtime:

```dockerfile
FROM gcr.io/distroless/nodejs26-debian13:nonroot
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
CMD ["dist/server.js"]          # the image's entrypoint is node
```

With pnpm, enable it through Corepack in the build stage (`corepack enable`) and install with `pnpm install --frozen-lockfile`; for a
workspace, `pnpm deploy --prod /out` produces a self-contained folder for one package.

## Python with uv

```dockerfile
# syntax=docker/dockerfile:1
FROM python:3.14-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.13.8 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-install-project
COPY src ./src
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-editable

FROM python:3.14-slim
RUN useradd --system --uid 10001 --no-create-home app
WORKDIR /app
COPY --from=build --chown=app:app /app/.venv /app/.venv
ENV PATH="/app/.venv/bin:$PATH"
USER app
EXPOSE 8000
CMD ["uvicorn", "myapp.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

The first `uv sync` installs only dependencies, so the layer survives source changes; the second installs the project itself.

## Python with pip

```dockerfile
FROM python:3.14-slim AS build
RUN python -m venv /opt/venv
COPY requirements.txt .
RUN /opt/venv/bin/pip install --no-cache-dir --require-hashes -r requirements.txt   # pinned with hashes (pip-compile --generate-hashes)

FROM python:3.14-slim
RUN useradd --system --uid 10001 --no-create-home app
COPY --from=build /opt/venv /opt/venv
WORKDIR /app
COPY src/ ./src/
ENV PATH="/opt/venv/bin:$PATH"
USER app
CMD ["python", "-m", "myapp"]
```

## .dockerignore

```text
.git
node_modules
dist
.venv
__pycache__
*.pyc
.env
.env.*
coverage
*.log
Dockerfile*
docker-compose*.yml
```

Without it, `COPY . .` sends the whole directory, including secrets and local dependency folders, to the build and invalidates the cache
on every change.

## BuildKit secrets and cache mounts

```dockerfile
# A private registry token used only during install; it never lands in a layer
RUN --mount=type=secret,id=npm_token,env=NPM_TOKEN npm ci
```

```bash
docker build --secret id=npm_token,env=NPM_TOKEN -t app .
```

`ARG` and `ENV` values are stored in the image history; never pass secrets through them. Cache mounts (`--mount=type=cache`) keep
package manager caches between builds without adding them to the image.

## Health checks

`HEALTHCHECK` is used by Docker and Compose, not by Kubernetes (which uses probes). A distroless or `scratch` image has no shell, curl
or wget, so the binary itself must provide the check:

```dockerfile
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 CMD ["/server", "healthcheck"]
```

## Review checklist

- [ ] Multi-stage; the runtime stage has no compilers or package manager caches.
- [ ] Base images pinned to a version (and a digest for production); no `latest`.
- [ ] Runs as a non-root user; files it needs are owned by that user.
- [ ] Lockfile copied and dependencies installed before the source.
- [ ] `.dockerignore` excludes `.git`, dependency folders and `.env` files.
- [ ] No secrets in `ARG`, `ENV` or copied files.
- [ ] One process per container, started with the exec form (`CMD ["node", ...]`) so it receives signals and shuts down gracefully.
- [ ] Image scanned; size checked.
