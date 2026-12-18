---
name: security-review
description: "Reviews code and configuration for security flaws and hardens web applications: broken access control and IDOR, injection (SQL, command, XSS, path traversal, SSRF), security misconfiguration, headers and CSP, CORS, secrets handling, supply chain and dependency scanning, file uploads, error handling that leaks or fails open, and security logging, mapped to the OWASP Top 10 2025. Use when reviewing a diff, file or service for vulnerabilities, hardening an app before launch, setting up security headers, CORS or secret scanning, or triaging a scanner finding. Not for designing login, tokens or sessions (oauth-auth), writing a bug bounty report about someone else's product (bugbounty-report), or general code style review (ts-dev, go-dev)."
metadata:
  tags: security web
  companions: oauth-auth
---

# Security review

A review answers three questions with evidence: who can reach this code, what can they control, and what happens if they lie. Read the
change and its callers, not only the diff. Every finding cites file and line, the attacker's input, the impact and the fix.

## Rules

1. **Authorization on every request, on the server, per record.** "Logged in" is not "allowed". Look up the record with the caller's
   tenant or owner predicate; return 404 for records the caller may not know about.
2. **Untrusted input never becomes code**: parameterized queries, argument arrays instead of shells, context-aware output encoding,
   allowlists for identifiers, paths and URLs.
3. **Fail closed.** An exception in an auth check, a missing config value or an unreachable dependency denies access; it never falls
   through to the allowed branch.
4. **Secrets live in a secret manager or the platform's encrypted environment**, never in code, logs, URLs, error messages or client
   bundles. A leaked secret is rotated first, then removed from history.
5. **Dependencies are pinned by lockfile, scanned in CI, and updated on a schedule**; new dependencies get a look at maintenance and
   install scripts.
6. **Defense in depth on the edge**: security headers, a CSP, rate limits on authentication and expensive routes, size limits on bodies
   and uploads.

## Injection, the classic

BAD: user input concatenated into SQL and into a shell.

```ts
await db.query(`SELECT * FROM users WHERE email = '${email}'`)
execSync(`convert ${filename} out.png`)
```

GOOD: parameters for the database, an argument array and an allowlist for the process.

```ts
await db.query('SELECT id, email FROM users WHERE email = $1', [email])

const SAFE_NAME = /^[\w-]{1,64}\.png$/
if (!SAFE_NAME.test(filename)) throw new ValidationError('filename')
execFileSync('convert', [path.join(UPLOAD_DIR, filename), 'out.png'])   // no shell, no option injection from a leading "-"
```

## Workflow

1. **Scope**: list the entry points the change adds or touches (routes, actions, jobs, webhooks, CLI flags) and the data each reads or
   writes.
2. **Run the tools first** and treat what they report as leads: secret scan (`gitleaks git`), dependency scan (`npm audit`, `pnpm audit`,
   `osv-scanner`, `pip-audit`, `govulncheck`), static analysis (Semgrep, CodeQL, gosec, Bandit), and the framework's own checks.
3. **Trace each entry point** against `references/review-checklist.md`: authentication, authorization per record, input parsing,
   output encoding, outbound requests, file access, error handling, logging.
4. **Check configuration**: headers, CORS, cookie flags, debug flags, default credentials, exposed admin and metrics routes, storage
   bucket permissions (`references/hardening.md`).
5. **Write findings** with severity from impact and exploitability (CVSS when a score is required), a minimal reproduction, and a
   concrete fix. Say what you did not review.

## Which reference

| Task | Read |
| --- | --- |
| Per-entry-point checklist mapped to the OWASP Top 10 2025, with examples of each flaw | `references/review-checklist.md` |
| Injection, XSS, path traversal, SSRF, uploads and deserialization: vulnerable and fixed code | `references/injection-and-input.md` |
| Security headers and CSP, CORS, secrets management and rotation, supply chain, security logging | `references/hardening.md` |

Related skills: `oauth-auth` for login, tokens, sessions, CSRF and password storage; `api-design` for rate limit and idempotency
design; `docker-kubernetes` for container hardening; `ci-cd-pipelines` for workflow permissions and pinning.
