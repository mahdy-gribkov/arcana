---
name: docker-kubernetes
description: "Writes and reviews container builds and Kubernetes manifests: multi-stage Dockerfiles with small pinned base images, non-root users, layer caching and BuildKit secrets, .dockerignore, Docker Compose for local development, and Kubernetes Deployments, Services, Gateway API or Ingress routing, ConfigMaps and Secrets, probes, resources, autoscaling, disruption budgets, network policies and security contexts, plus Helm basics. Use when containerizing an app, reviewing a Dockerfile or compose file, writing or hardening Kubernetes YAML, tuning probes or autoscaling, or debugging a pod that crashes, restarts or never becomes ready. Not for CI pipeline files (ci-cd-pipelines), cloud account or Terraform setup, or application performance tuning (performance-optimization)."
metadata:
  tags: docker kubernetes devops
  companions: ci-cd-pipelines
---

# Docker and Kubernetes

Read what exists first: the Dockerfile, compose file, manifests or Helm chart, and how CI builds and deploys them. Keep one way of
building the image; the same Dockerfile serves CI and local runs.

## Rules

1. **Multi-stage builds**: build tools stay in the build stage; the runtime image holds only the app and its runtime dependencies.
2. **Pinned, small bases**: a version tag at least (`node:26-alpine`, `python:3.14-slim`, `golang:1.27`), a digest for production
   images; never `latest`. Distroless or `scratch` for static binaries.
3. **Non-root at runtime**: a `USER` in the Dockerfile and `runAsNonRoot: true` in the pod, with a read-only root filesystem and all
   capabilities dropped.
4. **Cache-friendly order**: copy lockfiles, install dependencies, then copy the source.
5. **No secrets in images**: no `ENV` or `ARG` secrets, no `COPY .env`. Use BuildKit secret mounts at build time and runtime secrets
   (environment from a Secret, or a mounted file) at run time.
6. **Every container declares resource requests**, a readiness probe, and a liveness probe that checks only the process itself.
7. **Deploy by immutable reference** (a version tag or digest), and keep at least two replicas with a PodDisruptionBudget for anything
   user-facing.

## A Node.js image

BAD: one stage, root user, a floating tag, dependencies reinstalled on every source change.

```dockerfile
FROM node:latest
WORKDIR /app
COPY . .
RUN npm install
ENV API_KEY=abc123
CMD ["npm", "start"]
```

GOOD: two stages, cached dependency layer, non-root, no secrets.

```dockerfile
# syntax=docker/dockerfile:1
FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
```

The official Node.js images ship a `node` user (uid 1000). `CMD ["node", ...]` runs the process directly so it receives `SIGTERM`; `npm
start` in front of it swallows signals.

## Workflow

1. **Build the image** and check its size and user: `docker build -t app:dev .`, `docker image ls app`, `docker run --rm app:dev id`.
2. **Scan it** (`trivy image app:dev` or the registry's scanner) and fix critical findings by updating the base image first.
3. **Write or update manifests** from `references/k8s-manifests.md`; validate them (`kubectl apply --dry-run=server -f`, or `kubeconform`
   in CI) and lint the security context (`kube-score`, `kube-linter` or a policy engine).
4. **Roll out** and watch: `kubectl rollout status deploy/app`, then the readiness of new pods.
5. **Debug a failing pod** with the order in `references/k8s-manifests.md` (events, previous logs, probes, resources).

## Which reference

| Task | Read |
| --- | --- |
| Dockerfiles for Go, Node.js and Python, `.dockerignore`, BuildKit secrets and cache mounts, health checks | `references/dockerfiles.md` |
| Deployment, Service, Gateway API and Ingress, config, autoscaling, PDB, NetworkPolicy, CronJob, probes, debugging | `references/k8s-manifests.md` |
| Docker Compose for local development, Helm charts and values | `references/compose-and-helm.md` |

Related skills: `ci-cd-pipelines` for building, scanning and pushing images in CI; `security-review` for application security;
`performance-optimization` for application-level tuning.
