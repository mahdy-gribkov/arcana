# Pipeline templates

Every workflow below starts from the rules in `../SKILL.md`: read-only `permissions` at the top, a timeout per job, lockfile installs.
Action majors are the latest as of November 2026; pin by SHA where the repository requires it.

## Contents
- Node.js with pnpm: parallel checks, build once
- Python with uv
- Go
- Matrices
- Caching
- Artifacts between jobs
- Reusable workflows and composite actions
- Path filters and monorepos
- GitLab CI

## Node.js with pnpm: parallel checks, build once

```yaml
name: CI
on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    strategy:
      fail-fast: false
      matrix:
        task: [lint, typecheck, test]
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }
      - uses: ./.github/actions/setup          # composite action below
      - run: pnpm run ${{ matrix.task }}

  build:
    needs: check
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }
      - uses: ./.github/actions/setup
      - run: pnpm build
      - uses: actions/upload-artifact@v7
        with:
          name: dist
          path: dist/
          retention-days: 7
```

## Python with uv

```yaml
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    strategy:
      matrix:
        python-version: ['3.14', '3.15']
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }
      - uses: astral-sh/setup-uv@v10
        with:
          enable-cache: true
      - run: uv python install ${{ matrix.python-version }}
      - run: uv sync --locked --python ${{ matrix.python-version }}
      - run: uv run ruff check .
      - run: uv run ruff format --check .
      - run: uv run mypy src
      - run: uv run pytest --cov
```

## Go

```yaml
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }
      - uses: actions/setup-go@v7
        with:
          go-version-file: go.mod            # caches the module and build caches by default
      - run: go vet ./...
      - run: go test -race -count=1 ./...

  lint:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }
      - uses: actions/setup-go@v7
        with: { go-version-file: go.mod }
      - uses: golangci/golangci-lint-action@v9
        with:
          version: v2.15.0                   # pin; the same version runs locally (see the go-dev skill)

  vulncheck:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: golang/govulncheck-action@v1
        with:
          go-version-file: go.mod
```

## Matrices

```yaml
strategy:
  fail-fast: false                 # see every failing combination, not just the first
  matrix:
    os: [ubuntu-latest, windows-latest, macos-latest]
    node: [24, 26]
    exclude:
      - os: macos-latest
        node: 24
```

Test the runtime versions you support (for Node.js, the active and maintenance LTS lines) and the operating systems users run. macOS
and Windows runners cost more minutes than Linux; keep them to the jobs that need them.

## Caching

- `setup-node` (`cache: pnpm`), `setup-python`, `setup-go` and `setup-uv` cache dependency downloads keyed by the lockfile. Prefer them
  over hand-written `actions/cache` steps.
- Key a custom cache on the lockfile hash (`hashFiles('**/pnpm-lock.yaml')`), never on `github.sha`, and add `restore-keys` for a
  partial match.
- GitHub evicts caches beyond the repository's cache size limit (10 GB by default), least recently used first. Caches from the
  default branch are visible to every branch; a cache written on another branch or a pull request is visible only there.
- Docker layers: `cache-from: type=gha` and `cache-to: type=gha,mode=max` with `docker/build-push-action` (see
  `security-and-delivery.md`).

## Artifacts between jobs

Build once and pass the result on: `actions/upload-artifact` in the build job, `actions/download-artifact` (`@v8`) in later jobs.
Artifacts are for files between jobs and for reports; caches are for dependency downloads. Give artifacts a short `retention-days`.

## Reusable workflows and composite actions

```yaml
# .github/actions/setup/action.yml (composite: shared steps)
name: Setup
description: Install pnpm, Node.js and dependencies
runs:
  using: composite
  steps:
    - uses: pnpm/action-setup@v6
    - uses: actions/setup-node@v7
      with:
        node-version-file: .nvmrc
        cache: pnpm
    - run: pnpm install --frozen-lockfile
      shell: bash                          # every run step in a composite action names its shell
```

```yaml
# .github/workflows/deploy-reusable.yml (reusable: a whole job)
on:
  workflow_call:
    inputs:
      environment: { type: string, required: true }
    secrets:
      DEPLOY_TOKEN: { required: true }

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: ${{ inputs.environment }}
    timeout-minutes: 15
    steps:
      - run: ./scripts/deploy.sh
        env:
          DEPLOY_TOKEN: ${{ secrets.DEPLOY_TOKEN }}
```

Pass secrets explicitly to reusable workflows. `secrets: inherit` hands every secret of the caller to the callee; use it only for
workflows in the same repository that need them.

## Path filters and monorepos

```yaml
on:
  pull_request:
    paths-ignore:
      - 'docs/**'
      - '**/*.md'
```

A path-filtered workflow that is a required status check never reports on a docs-only pull request, which blocks the merge. Either
filter inside the job (a `changes` job with `dorny/paths-filter` and `if:` conditions) or make the required check a summary job that
always runs. In a monorepo, run only the affected packages (`pnpm --filter "...[origin/main]" test`, `turbo run test --affected`,
`nx affected`).

## GitLab CI

```yaml
stages: [test, build, deploy]

default:
  interruptible: true

variables:
  UV_CACHE_DIR: "$CI_PROJECT_DIR/.uv-cache"

test:
  stage: test
  image: ghcr.io/astral-sh/uv:python3.14-trixie-slim
  cache:
    key:
      files: [uv.lock]
    paths: [.uv-cache]
  script:
    - uv sync --locked
    - uv run pytest --junitxml=report.xml
  artifacts:
    reports:
      junit: report.xml

build:
  stage: build
  image: docker:29
  services: ["docker:29-dind"]
  script:
    - docker login -u "$CI_REGISTRY_USER" -p "$CI_REGISTRY_PASSWORD" "$CI_REGISTRY"
    - docker build -t "$CI_REGISTRY_IMAGE:$CI_COMMIT_SHA" .
    - docker push "$CI_REGISTRY_IMAGE:$CI_COMMIT_SHA"
  rules:
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH

deploy-production:
  stage: deploy
  environment: production
  script: ["./scripts/deploy.sh"]
  rules:
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH
      when: manual
```

Differences from GitHub Actions: `stages` set the order and jobs in one stage run in parallel; caches are per runner unless a
distributed cache is configured; `artifacts` pass files between stages; `rules` replace `if:` and path filters (`rules: changes:`);
protected variables reach only protected branches and tags.
