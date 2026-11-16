# Scoring and the report

## Contents
- Priority of a finding
- Domain health scores
- Cross-domain chains
- Report template

## Priority of a finding

`priority = severity (1 to 5) x likelihood (1 to 5)`

| Band | Score | Action |
| --- | --- | --- |
| Critical | 20 to 25 | fix before the next release |
| High | 12 to 19 | fix in the current cycle |
| Medium | 6 to 11 | plan it |
| Low | 1 to 5 | track it |

Severity is the damage if it happens (data loss or exposure is 5, a cosmetic defect is 1). Likelihood is how reachable it is
(anonymous and trivial is 5, needs an insider and a rare race is 1). Effort is recorded separately and orders work within a band.

## Domain health scores

| Domain | Weight | What to check |
| --- | --- | --- |
| Security | 20% | access control, injection, secrets, dependency vulnerabilities, auth and session handling |
| Data | 15% | schema constraints, migrations, indexes for real queries, backups and retention |
| Backend | 15% | error handling, concurrency, API consistency, input validation |
| External services | 10% | timeouts, retries, idempotency, fallbacks, rate limits |
| Frontend | 10% | bundle size, accessibility, state management, error states |
| Infrastructure | 10% | CI gates, container and deploy config, environment config, health checks, observability |
| Performance | 10% | N+1 queries, missing indexes, caching, memory growth |
| Quality | 10% | tests that can fail, lint and type strictness, dead code, documentation that matches the code |

```text
domain_score = max(0, 100 - 20 x critical - 10 x high - 3 x medium)
overall = sum(domain_score x weight)
```

Adjust the weights when the system's risk profile demands it (a payment service weighs security and data higher) and state the
weights in the report. A domain you did not examine is reported as "not assessed", not as 100.

## Cross-domain chains

Single findings that combine into a larger risk:

1. **Privilege escalation**: a route missing its guard plus an IDOR in the handler.
2. **Data leak**: verbose error messages plus responses that return whole database rows.
3. **Cascading outage**: N+1 queries plus no caching plus no pagination plus no timeouts on the caller.
4. **Silent corruption**: swallowed errors plus non-idempotent retries plus no constraint in the database.

Report a chain as its own finding at the severity of the combined effect, and link the parts.

## Report template

```markdown
# Codebase analysis: <project>

## Summary
- Overall health: 62/100 (weights: default)
- Findings: 2 critical, 5 high, 11 medium, 7 low
- Coverage: read cmd/, internal/, web/app/; ran lint, tests, deadcode, govulncheck, gitleaks; did not read web/legacy/ or infra/

## Domain scores
| Domain | Score | Critical | High | Medium | Notes |
| --- | --- | --- | --- | --- | --- |
| Security | 45 | 1 | 2 | 1 | |
| Data | 78 | 0 | 1 | 4 | |
| Frontend | not assessed | | | | out of scope |

## Findings
### [CRIT-001] SQL built from user input
- Location: api/users.go:47
- Evidence: <test or command output>
- Impact: <who can do what>
- Fix: <change> (effort: 1 hour)

## Remediation plan
### Phase 1: critical
- [ ] CRIT-001 parameterize the search query (owner: api package)
- [ ] CRIT-002 rotate the committed signing key, then remove it from history

### Phase 2: high
- [ ] HIGH-001 index orders(user_id, created_at)

### Phase 3: medium and low
- [ ] ...

## Not verified
- <claims that need runtime access, production data or another team>
```
