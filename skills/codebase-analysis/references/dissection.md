# The four phases

Commands assume a POSIX shell with git; prefer the agent's file search tools (Glob, Grep) over recursive shell commands where they
exist.

## Contents
- Phase 1: structure
- Phase 2: data flow
- Phase 3: logic and flow
- Phase 4: remediation planning

## Phase 1: structure

```bash
# Identity and activity
cat package.json go.mod pyproject.toml Cargo.toml 2>/dev/null | head -80
git log --oneline -20
git shortlog -sn --no-merges --since="1 year ago" | head -10     # who knows the code
git log --format= --name-only --since="6 months ago" | sort | uniq -c | sort -rn | head -20   # hot files

# Size by language, ignoring vendored and generated folders
git ls-files | grep -vE '(^|/)(node_modules|vendor|dist|build)/' | sed 's/.*\.//' | sort | uniq -c | sort -rn | head
```

Find the entry points: `main` packages (`cmd/*/main.go`), the server start (`app.listen`, `createServer`, framework route folders such
as `app/` or `pages/`), CLI definitions, queue consumers, scheduled jobs, and anything the deployment config starts.

Write a structural map:

```text
project/
  cmd/server        entry point: HTTP API (12 routes)
  cmd/worker        entry point: queue consumer (3 job types)
  internal/billing  business logic, depends on internal/store
  internal/store    PostgreSQL access, 41 migrations
  web/              Next.js front end (App Router)
  .github/workflows CI: lint, test, deploy on tag
```

Note the build and deploy path (CI files, Dockerfiles, infrastructure code) and the configuration each environment needs.

## Phase 2: data flow

Trace each main journey from the entry point to storage and back, and record where each concern happens:

```text
HTTP request -> handler -> service -> repository -> database
   parse?        authz?     rules?     query safe?   constraints?
```

**BAD**: no validation boundary; raw input goes to storage.

```go
func CreateUser(w http.ResponseWriter, r *http.Request) {
	var user User
	_ = json.NewDecoder(r.Body).Decode(&user)
	db.Create(&user)
}
```

**GOOD**: parse and validate at the boundary, map explicitly, handle every error.

```go
func (h *Handler) CreateUser(w http.ResponseWriter, r *http.Request) {
	var req CreateUserRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&req); err != nil {
		writeProblem(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if err := req.Validate(); err != nil {
		writeProblem(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	if err := h.users.Create(r.Context(), req.ToUser()); err != nil {
		h.log.ErrorContext(r.Context(), "create user", "err", err)
		writeProblem(w, http.StatusInternalServerError, "internal error")
		return
	}
	w.WriteHeader(http.StatusCreated)
}
```

For each journey, answer: where is input parsed, where is the caller authorized for this record, which transaction boundaries exist,
what is logged, and what happens when a downstream call fails.

## Phase 3: logic and flow

**Concurrency**: shared mutable state without synchronization, goroutines or promises with no owner, races on check-then-act.

```go
// BAD: concurrent map writes crash the process
var cache = map[string]string{}

// GOOD: a mutex-guarded map (sync.Map fits only append-mostly or disjoint-key workloads)
type Cache struct {
	mu    sync.RWMutex
	items map[string]string
}

func (c *Cache) Get(key string) (string, bool) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	value, ok := c.items[key]
	return value, ok
}
```

Run the race detector or the language's equivalent where tests exist (`go test -race ./...`).

**Error handling**: swallowed errors (`_ =`, empty `catch`, `except: pass`), errors that turn into success values, retries without a
limit, and failure paths that skip authorization or leave partial writes.

**External calls**: timeouts, retries with backoff, idempotency, and what the user sees when the dependency is down.

**Dead code**: use the tools, not grep heuristics.

| Language | Tool |
| --- | --- |
| Go | `deadcode ./...` (golang.org/x/tools/cmd/deadcode), `staticcheck` (U1000) |
| TypeScript, JavaScript | `npx knip` (unused files, exports and dependencies) |
| Python | `vulture` with a whitelist for framework entry points |
| Any | coverage reports from the existing tests show code no test reaches |

Confirm each candidate before listing it: reflection, dependency injection, framework conventions and dynamic imports hide real uses.

## Phase 4: remediation planning

Group findings by priority band (`scoring-and-report.md`) and order each band by effort and dependency. Each item names the layer that
owns the fix (a package, a service, a team), the test or check that proves it, and an effort estimate. Fixes that need a design
decision get a design note (`design-doc` skill) before code.
