# Docker Compose and Helm

## Contents
- Compose for local development
- Compose watch
- Helm charts
- Helm values and secrets

## Compose for local development

```yaml
# compose.yaml
services:
  api:
    build:
      context: .
      target: build                 # the build stage has the dev tooling
    command: npm run dev
    ports: ["3000:3000"]
    environment:
      DATABASE_URL: postgres://app:app@db:5432/app
      REDIS_URL: redis://cache:6379
    depends_on:
      db: { condition: service_healthy }
      cache: { condition: service_started }

  db:
    image: postgres:18-alpine
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: app        # local only; never reuse real credentials here
      POSTGRES_DB: app
    volumes:
      - pgdata:/var/lib/postgresql
    ports: ["127.0.0.1:5432:5432"]  # bind to localhost, not every interface
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app -d app"]
      interval: 5s
      timeout: 3s
      retries: 10

  cache:
    image: redis:8-alpine
    ports: ["127.0.0.1:6379:6379"]

volumes:
  pgdata:
```

- The file name `compose.yaml` and the `docker compose` command (Compose v2) are current; the top-level `version:` key is obsolete.
- From PostgreSQL 18, the official image stores data under `/var/lib/postgresql/<major>/docker`, so mount `/var/lib/postgresql`; older
  majors mount `/var/lib/postgresql/data`.
- Publish database ports on `127.0.0.1` only. A bare `"5432:5432"` exposes the database on every network interface of the machine.
- Keep local secrets in an untracked `.env` file next to `compose.yaml`; Compose reads it for variable substitution.

## Compose watch

```yaml
services:
  api:
    develop:
      watch:
        - action: sync
          path: ./src
          target: /app/src
        - action: rebuild
          path: package-lock.json
```

`docker compose watch` syncs source changes into the running container and rebuilds when the lockfile changes, which avoids bind-mount
performance problems on macOS and Windows and the `node_modules` volume trick.

## Helm charts

```bash
helm create api                                   # scaffold: Chart.yaml, values.yaml, templates/
helm lint ./api
helm template api ./api -f values-prod.yaml       # render locally and read the YAML before applying
helm upgrade --install api ./api --namespace prod --create-namespace \
  -f values-prod.yaml --set image.tag=1.4.2 --atomic --wait
helm history api -n prod
helm rollback api <revision> -n prod
```

- `--atomic` rolls back automatically when the upgrade fails; `--wait` waits for the resources to become ready.
- Keep templates generic and put environment differences in `values-<env>.yaml`.
- Pin chart dependencies in `Chart.lock` (`helm dependency update`) and commit it.
- Render templates in CI and validate the output with `kubeconform`, so a values change cannot produce invalid YAML.

## Helm values and secrets

Never put secret values in `values.yaml` or pass them with `--set` in shell history. Reference a Secret that External Secrets, Sealed
Secrets or a CSI driver manages, or use a values file encrypted with SOPS (the `helm-secrets` plugin). The chart should take the name of
an existing Secret as a value rather than creating one from plain-text input.
