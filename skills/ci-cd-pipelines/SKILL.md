---
name: ci-cd-pipelines
description: "Writes, reviews and speeds up CI/CD pipelines in GitHub Actions and GitLab CI: workflow structure, least-privilege permissions and pinned actions, matrices, dependency and Docker layer caching, artifacts, reusable workflows and composite actions, environments with protected secrets, OIDC to cloud providers, releases and npm trusted publishing, deployment strategies, and branch protection checks. Use when creating or fixing a workflow file, a build is slow or flaky in CI, setting up deployment or release automation, hardening workflow security, or configuring required status checks. Not for writing the Dockerfile itself (docker-kubernetes), local git hooks (git-workflow) or the tests a pipeline runs (testing, go-dev)."
metadata:
  tags: ci-cd github-actions devops
  companions: docker-kubernetes
---

# CI/CD pipelines

A pipeline is code that holds production credentials. Keep it fast, deterministic and least-privileged. Read the existing workflows
and the repository's package manager and scripts first; CI calls the same scripts a developer runs locally.

## Rules

1. **Least privilege**: set `permissions: contents: read` at the top of every workflow and grant more per job only where needed
   (`packages: write`, `id-token: write`).
2. **Pin third-party actions to a full commit SHA** with the version in a comment, and let Dependabot or Renovate update them.
   First-party `actions/*` may use a major tag if the repository accepts that risk.
3. **No untrusted input in `run:` scripts.** Pass `${{ github.event.* }}` values through `env:` and quote them; never interpolate them
   into the script text.
4. **Fork code runs without secrets.** A `pull_request_target` or `workflow_run` job that has secrets must not check out and run the
   pull request's code.
5. **Every job has `timeout-minutes`**; the default is 360. Use `concurrency` to cancel superseded runs on pull requests.
6. **Install from the lockfile** (`npm ci`, `pnpm install --frozen-lockfile`, `uv sync --locked`, `go mod download`) and cache by
   lockfile hash.
7. **Deploy credentials come from OIDC** (short-lived cloud tokens) or environment-scoped secrets behind required reviewers, never
   long-lived keys in repository secrets.

## A workflow that follows the rules

BAD: write-all token, floating third-party action, script injection, no timeout.

```yaml
on: [pull_request_target]
jobs:
  greet:
    runs-on: ubuntu-latest
    steps:
      - uses: some-org/some-action@main
      - run: echo "Thanks for ${{ github.event.pull_request.title }}"
```

GOOD:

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
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: pnpm/action-setup@v6          # reads "packageManager" from package.json
      - uses: actions/setup-node@v7
        with:
          node-version-file: .nvmrc
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm lint
      - run: pnpm test
      - run: pnpm build
```

The action majors in these examples are the latest releases as of November 2026. Read each action's releases page before copying,
and pin by SHA in repositories that require it.

## Workflow

1. **Read** the existing workflows, `package.json` scripts (or Makefile, Taskfile), the lockfile and the branch protection rules.
2. **Draft the job graph**: independent checks (lint, types, unit tests) in parallel; build once; integration or end-to-end tests on the
   built artifact; deploy last behind an environment.
3. **Harden**: permissions, pinned actions, `persist-credentials: false`, no untrusted interpolation, environment protection.
4. **Speed up**: cache by lockfile, run only affected packages in a monorepo, split long test suites with sharding.
5. **Lint the workflow** with `actionlint` (and `zizmor` for security findings) before pushing.
6. **Verify** on a branch: the run is green, the summary shows no flaky retries, and the required checks in branch protection match the
   job names.

## Which reference

| Task | Read |
| --- | --- |
| Node.js, Python and Go workflows, matrices, caching, artifacts, reusable workflows, composite actions, GitLab CI | `references/pipeline-templates.md` |
| Workflow security, environments, OIDC, Docker image builds, releases with provenance, deployment strategies, branch protection | `references/security-and-delivery.md` |

Related skills: `docker-kubernetes` for Dockerfiles and manifests, `git-workflow` for commit conventions and local hooks,
`security-review` for dependency and secret scanning policy, `testing` and `go-dev` for what the test jobs run.
