# Hardening: headers, CORS, secrets, supply chain, logging

## Contents
- Security headers
- Content Security Policy
- CORS
- Secrets management and rotation
- Supply chain and dependency scanning
- Security logging
- Rate limits and body limits

## Security headers

```nginx
add_header Strict-Transport-Security "max-age=63072000; includeSubDomains" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
add_header Cross-Origin-Opener-Policy "same-origin" always;
add_header Content-Security-Policy "..." always;   # see below
```

- Add `preload` to HSTS only when every subdomain serves HTTPS and you intend to submit the domain to the preload list; removal is slow.
- `frame-ancestors 'none'` in the CSP replaces `X-Frame-Options: DENY`; keep both if old browsers matter.
- Set headers in one place (the proxy, the framework config or middleware), and test them on the deployed response.

## Content Security Policy

A nonce-based policy blocks injected scripts even when an XSS slips through:

```text
Content-Security-Policy:
  default-src 'self';
  script-src 'self' 'nonce-{per-request-random}' 'strict-dynamic';
  style-src 'self';
  img-src 'self' data: https:;
  connect-src 'self' https://api.example.com;
  frame-ancestors 'none';
  base-uri 'none';
  form-action 'self';
  object-src 'none'
```

- Generate a fresh nonce per response and put it on every `<script>` you render; frameworks such as Next.js read it from a request
  header set in the proxy.
- Avoid `'unsafe-inline'` and `'unsafe-eval'` in `script-src`. Inline styles are a smaller risk; remove `'unsafe-inline'` from
  `style-src` when the styling stack allows it.
- Roll out with `Content-Security-Policy-Report-Only` and a `report-to` endpoint, fix the violations, then enforce.

## CORS

```ts
// BAD: a wildcard with credentials (browsers reject it), or reflecting any Origin back
app.use(cors({ origin: true, credentials: true }))

// GOOD: an explicit allowlist
const ALLOWED_ORIGINS = ['https://app.example.com', 'https://admin.example.com']
app.use(cors({ origin: ALLOWED_ORIGINS, credentials: true, methods: ['GET', 'POST', 'PATCH', 'DELETE'], maxAge: 600 }))
```

CORS controls which origins may read responses in a browser; it is not authentication and does not stop server-to-server calls or CSRF.
Never allow `null` as an origin, and match origins exactly, not with a suffix check that `evil-example.com` passes.

## Secrets management and rotation

- Store secrets in a secret manager (AWS Secrets Manager or SSM Parameter Store SecureString, GCP Secret Manager, Azure Key Vault,
  Vault, Doppler, 1Password) or the platform's encrypted environment variables. Commit only `.env.example` with names.
- Validate required secrets at startup and fail with the name of the missing one, never the value.
- Scan for secrets before commit and in CI:

```yaml
# .pre-commit-config.yaml
repos:
  - repo: https://github.com/gitleaks/gitleaks
    rev: v8.30.1
    hooks:
      - id: gitleaks
```

  `gitleaks git` scans history and `gitleaks dir` scans a folder (the old `detect` and `protect` commands are deprecated). Enable the
  host's push protection too (GitHub secret scanning).
- **Rotate** on a schedule your policy sets and immediately when a secret may have leaked: create the new secret, deploy code that
  accepts both old and new, switch every client, then revoke the old one. A database password rotates without downtime with two roles
  of identical grants, switching the live role at each rotation.
- **A leaked secret**: revoke or rotate it first, then remove it from the code and, if needed, from history (`git filter-repo`).
  Rewriting history does not un-leak it.

## Supply chain and dependency scanning

| Ecosystem | Scan |
| --- | --- |
| npm, pnpm | `npm audit --omit=dev`, `pnpm audit --prod`, or `osv-scanner scan source -r .` |
| Python | `pip-audit` |
| Go | `govulncheck ./...` (call-graph aware: reports only reachable vulnerabilities) |
| Containers | `trivy image <image>` or the registry's scanner |
| Any lockfile | `osv-scanner` |

- Install with the lockfile in CI (`npm ci`, `pnpm install --frozen-lockfile`, `uv sync --locked`, `go mod download`).
- Disable or review install scripts for new dependencies (`pnpm` asks before running them; `npm ci --ignore-scripts` where possible).
- Enable Dependabot or Renovate with grouped updates, and review the changelog of security-relevant packages.
- Pin GitHub Actions by commit SHA and give workflows least-privilege `permissions` (see `ci-cd-pipelines`).
- Publish packages with provenance (npm trusted publishing) so consumers can verify the build.

## Security logging

Log authentication successes and failures, MFA changes, password resets, permission denials, admin actions and changes to roles, with
user id, source IP, time and outcome. Never log passwords, tokens, session ids, full card numbers or secrets; redact before the logger,
not after. Alert on bursts of failures and on access from unusual places, and keep logs where an attacker with app access cannot edit
them.

## Rate limits and body limits

Rate limit login, password reset, signup, OTP verification and any expensive search, per account and per IP. Limit request body size
at the proxy and in the app, and limit JSON depth and array lengths in the schema. Algorithms and headers are in the `api-design`
skill.
