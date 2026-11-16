# Review checklist (OWASP Top 10 2025)

Source: OWASP Top 10:2025 (top10.owasp.org). Cite the category as `A01:2025` and so on in findings. The checks below are what a reviewer
can verify in code and configuration; each points at the pattern to look for.

## Contents
- The ten categories and what to check
- Per entry point
- Writing a finding

## The ten categories and what to check

| Category | Check in the code |
| --- | --- |
| A01:2025 Broken Access Control | every handler checks the caller's right to this record (owner or tenant predicate in the query); no IDOR through ids in URLs or bodies; admin routes guarded server-side; SSRF (now part of this category): outbound URLs are allowlisted |
| A02:2025 Security Misconfiguration | debug off in production, default accounts removed, security headers and CSP set, CORS allowlisted, verbose errors off, cloud storage private |
| A03:2025 Software Supply Chain Failures | lockfile committed and used (`npm ci`, `uv sync --locked`), dependency and secret scanning in CI, actions and images pinned, install scripts reviewed, provenance for published packages |
| A04:2025 Cryptographic Failures | TLS everywhere, Argon2id or scrypt for passwords, no home-made crypto, keys from a secret manager, random values from a CSPRNG |
| A05:2025 Injection | parameterized SQL, no shell strings, context-aware encoding, no `eval` or template injection, allowlisted identifiers |
| A06:2025 Insecure Design | threat model for the feature, limits on abuse (rate, size, cost), business rules enforced on the server, safe defaults |
| A07:2025 Authentication Failures | rate-limited login, MFA available for privileged users, session fixation prevented (new id at login), sessions expire and revoke |
| A08:2025 Software or Data Integrity Failures | signed updates and webhooks verified (HMAC over the raw body, timestamp tolerance), no unsafe deserialization, SRI on third-party scripts |
| A09:2025 Security Logging and Alerting Failures | auth events, permission denials and admin actions logged with who, what and when; no secrets or tokens in logs; alerts on spikes |
| A10:2025 Mishandling of Exceptional Conditions | errors fail closed, exceptions do not skip authorization, partial failures do not leave inconsistent state, error bodies leak no internals |

## Per entry point

For each route, action, job or webhook the change touches:

1. **Who can call it?** Anonymous, any user, a role, another service. Is that enforced in this code path?
2. **Which record does it touch, and is ownership checked in the same query?**

```ts
// BAD: any signed-in user can read any invoice by changing the id (IDOR)
const invoice = await db.invoice.findUnique({ where: { id } })

// GOOD: the owner predicate is part of the lookup; a miss and a denial look the same (404)
const invoice = await db.invoice.findFirst({ where: { id, accountId: session.accountId } })
if (!invoice) return notFound()
```

3. **What input does it accept?** Parsed once with a schema (types, lengths, ranges), unknown fields rejected, size limits on the body.
4. **Where does the input go?** SQL, shell, file paths, HTML, URLs fetched by the server, logs, templates, regexes (ReDoS).
5. **What does it return on error?** A generic message and an id; the details go to the log.
6. **What does it log?** The security-relevant event, without tokens, passwords or personal data beyond an id.
7. **Can it be abused at scale?** Rate limit, cost limit, idempotency for retries.
8. **Does it fail closed** when a dependency is down or a config value is missing?

## Writing a finding

```text
[High] A01:2025 IDOR on invoice download
Location: src/app/api/invoices/[id]/route.ts:14
Input: the id path segment, any authenticated user
Impact: reads any account's invoice, including names and amounts
Reproduce: sign in as user B, GET /api/invoices/<id of user A's invoice> -> 200 with A's data
Fix: look the invoice up with { id, accountId: session.accountId } and return 404 when it is missing
```

Severity follows impact and exploitability: unauthenticated remote data access or code execution is critical; an authenticated user
reading another tenant's data is high; information leaks that need another bug to matter are low. State what was out of scope.
