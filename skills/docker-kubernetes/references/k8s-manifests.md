# Kubernetes manifests

Checked against Kubernetes 1.37 APIs. Validate against your cluster's version (`kubectl api-resources`, `kubeconform
-kubernetes-version`).

## Contents
- Deployment
- Probes
- Service
- Routing: Gateway API and Ingress
- ConfigMaps and Secrets
- Autoscaling
- PodDisruptionBudget
- NetworkPolicy
- CronJob
- Debugging a pod

## Deployment

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  labels: { app.kubernetes.io/name: api }
spec:
  replicas: 3
  revisionHistoryLimit: 5
  selector:
    matchLabels: { app.kubernetes.io/name: api }
  strategy:
    type: RollingUpdate
    rollingUpdate: { maxSurge: 1, maxUnavailable: 0 }
  template:
    metadata:
      labels: { app.kubernetes.io/name: api }
    spec:
      serviceAccountName: api
      automountServiceAccountToken: false        # true only if the app calls the Kubernetes API
      securityContext:
        runAsNonRoot: true
        runAsUser: 10001
        fsGroup: 10001
        seccompProfile: { type: RuntimeDefault }
      terminationGracePeriodSeconds: 30
      containers:
        - name: api
          image: ghcr.io/example/api:1.4.2       # or @sha256:<digest>
          ports:
            - { name: http, containerPort: 8080 }
          envFrom:
            - configMapRef: { name: api-config }
          env:
            - name: DATABASE_URL
              valueFrom: { secretKeyRef: { name: api-secrets, key: database-url } }
          resources:
            requests: { cpu: 100m, memory: 256Mi }
            limits: { memory: 512Mi }            # a memory limit; a CPU limit is optional and can cause throttling
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities: { drop: ["ALL"] }
          volumeMounts:
            - { name: tmp, mountPath: /tmp }
          startupProbe:
            httpGet: { path: /health/live, port: http }
            periodSeconds: 5
            failureThreshold: 30                 # up to 150 s to start
          readinessProbe:
            httpGet: { path: /health/ready, port: http }
            periodSeconds: 5
            failureThreshold: 3
          livenessProbe:
            httpGet: { path: /health/live, port: http }
            periodSeconds: 15
            failureThreshold: 3
      volumes:
        - name: tmp
          emptyDir: {}
```

The app must handle `SIGTERM`: stop accepting new requests, finish in-flight ones within the grace period, then exit. A short
`preStop` sleep (or the native `lifecycle.preStop.sleep`) gives load balancers time to drop the pod before it stops listening.

## Probes

| Probe | Question | On failure | Checks |
| --- | --- | --- | --- |
| Startup | has it finished starting? | keeps liveness and readiness off until it passes | the same endpoint as liveness |
| Readiness | can it take traffic now? | removes the pod from Service endpoints | dependencies it needs to serve (database, cache) |
| Liveness | is the process stuck? | restarts the container | the process only, never a dependency |

A liveness probe that checks the database restarts every healthy pod during a database outage and turns a partial failure into a full
one.

```go
mux.HandleFunc("GET /health/live", func(w http.ResponseWriter, r *http.Request) {
	w.WriteHeader(http.StatusOK)
})
mux.HandleFunc("GET /health/ready", func(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), readinessTimeout)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	w.WriteHeader(http.StatusOK)
})
```

## Service

```yaml
apiVersion: v1
kind: Service
metadata:
  name: api
spec:
  selector: { app.kubernetes.io/name: api }
  ports:
    - { name: http, port: 80, targetPort: http }
```

## Routing: Gateway API and Ingress

The Gateway API (`gateway.networking.k8s.io/v1`) is the successor to Ingress and is supported by most current controllers.

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: api
spec:
  parentRefs:
    - name: public-gateway           # a Gateway owned by the platform team, with the TLS listener
  hostnames: ["api.example.com"]
  rules:
    - matches:
        - path: { type: PathPrefix, value: / }
      backendRefs:
        - { name: api, port: 80 }
```

The community `ingress-nginx` controller was retired in March 2026: no more releases or security fixes. Existing installs keep
running, but plan the move to a maintained controller or the Gateway API, and translate the `nginx.ingress.kubernetes.io/*`
annotations (rate limits, rewrites, body size) to the new controller's equivalents. An `Ingress` resource itself is still a stable
Kubernetes API that other controllers implement.

## ConfigMaps and Secrets

```yaml
apiVersion: v1
kind: ConfigMap
metadata: { name: api-config }
data:
  LOG_LEVEL: info
  CORS_ORIGINS: https://app.example.com
```

Kubernetes Secrets are base64-encoded, not encrypted, and are encrypted at rest only if the cluster enables it. Do not commit Secret
manifests with values; sync them from a secret manager with the External Secrets Operator or the cloud's CSI driver, or commit them
encrypted (Sealed Secrets, SOPS). Restrict `get` and `list` on Secrets with RBAC.

## Autoscaling

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata: { name: api }
spec:
  scaleTargetRef: { apiVersion: apps/v1, kind: Deployment, name: api }
  minReplicas: 3
  maxReplicas: 20
  metrics:
    - type: Resource
      resource: { name: cpu, target: { type: Utilization, averageUtilization: 70 } }
  behavior:
    scaleDown:
      stabilizationWindowSeconds: 300
      policies: [{ type: Percent, value: 25, periodSeconds: 60 }]
```

Utilization is measured against requests, so set realistic CPU requests. Memory is a poor scaling signal for runtimes with garbage
collection; scale on CPU, request rate or queue depth (through KEDA or custom metrics) instead.

## PodDisruptionBudget

```yaml
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata: { name: api }
spec:
  minAvailable: 2
  selector:
    matchLabels: { app.kubernetes.io/name: api }
```

Without one, a node drain can evict every replica at once. Spread replicas across nodes and zones with `topologySpreadConstraints`.

## NetworkPolicy

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: { name: api }
spec:
  podSelector:
    matchLabels: { app.kubernetes.io/name: api }
  policyTypes: [Ingress, Egress]
  ingress:
    - from:
        - namespaceSelector:
            matchLabels: { kubernetes.io/metadata.name: gateway-system }
      ports: [{ port: 8080 }]
  egress:
    - to:
        - podSelector:
            matchLabels: { app.kubernetes.io/name: postgres }
      ports: [{ port: 5432 }]
    - to:
        - namespaceSelector:
            matchLabels: { kubernetes.io/metadata.name: kube-system }
          podSelector:
            matchLabels: { k8s-app: kube-dns }
      ports: [{ port: 53, protocol: UDP }, { port: 53, protocol: TCP }]
```

NetworkPolicies need a CNI that enforces them. Start with a default-deny policy per namespace, then allow the flows each app needs.
`kubernetes.io/metadata.name` is set on every namespace automatically, so it is a reliable selector.

## CronJob

```yaml
apiVersion: batch/v1
kind: CronJob
metadata: { name: nightly-report }
spec:
  schedule: "0 2 * * *"
  timeZone: Etc/UTC
  concurrencyPolicy: Forbid
  successfulJobsHistoryLimit: 3
  failedJobsHistoryLimit: 3
  jobTemplate:
    spec:
      backoffLimit: 2
      activeDeadlineSeconds: 3600
      template:
        spec:
          restartPolicy: OnFailure
          containers:
            - name: report
              image: ghcr.io/example/api:1.4.2
              args: ["report", "--date=yesterday"]
              envFrom: [{ secretRef: { name: report-secrets } }]
```

The job must be idempotent: a retry or a missed-schedule catch-up runs it again.

## Debugging a pod

1. `kubectl get pods` and `kubectl describe pod <pod>`: read the events (image pull errors, scheduling, probe failures, OOMKilled).
2. `kubectl logs <pod> --previous`: the logs of the crashed container, not the restarted one.
3. Probes: a liveness probe that fails during startup causes restart loops; add or lengthen the startup probe.
4. Resources: `OOMKilled` means the memory limit is too low or there is a leak; `Pending` with `Insufficient cpu` means requests do
   not fit any node.
5. Config: a missing ConfigMap or Secret key leaves the pod in `CreateContainerConfigError`.
6. `kubectl debug -it <pod> --image=busybox --target=<container>` for a shell next to a distroless container.
