---
name: codebase-analysis
description: "Analyzes a whole codebase systematically and writes an evidence-based report: structure and entry points, data flow from input to storage, logic, concurrency and error handling, dead code, health scores across eight domains (security, data, backend, external services, frontend, infrastructure, performance, quality), cross-domain risk chains and a prioritized remediation plan. Use when onboarding to an unfamiliar repository, auditing a codebase before production or an acquisition, assessing technical debt, or asked to map the architecture or find dead code across a project. Not for reviewing a single diff or pull request (ts-dev, go-dev), a focused vulnerability review (security-review) or a design note for a new change (design-doc)."
metadata:
  tags: code-review architecture
  companions: security-review
---

# Codebase analysis

Analyze from evidence, not impressions. Every finding cites `file:line` or a command output, carries a severity, and ends in a concrete
action. Say what you did not read: a report that claims to cover a repository it sampled is worse than an honest partial one.

## Rules

1. **Manifests before code**: package manifests, lockfiles, CI workflows, deployment config, migrations and READMEs answer most
   structural questions faster than reading source.
2. **Run the tools before judging**: the project's own lint, type check and tests, a dead-code finder, dependency and secret scanners.
   A tool finding is evidence; restate it with its location, do not re-derive it by hand.
3. **Trace real paths end to end**: pick the main user journeys and follow each from entry point to storage and back.
4. **Score by impact and likelihood**, not by how easy a fix is. Effort orders work inside a priority band; it never sets the band.
5. **Separate facts from judgments**: label each item as observed (with evidence), inferred, or not verified.

## A finding that can be acted on

BAD: vague, unsourced, no action.

```text
The codebase has some security issues and could use more tests.
```

GOOD: located, explained, prioritized, with the fix.

```text
[CRIT-001] SQL built from user input
Domain: Security (A05:2025 Injection)
Location: api/users.go:47, the search handler concatenates the q parameter into the WHERE clause
Evidence: go test ./api -run TestSearchInjection fails with a crafted q value (added during the audit)
Impact: any visitor can read or alter every table the service account can reach
Fix: parameterized query; add the test above to the suite (effort: 1 hour)
```

## Workflow

1. **Structure**: identity, entry points, directory map, dependencies, build and deploy path (`references/dissection.md`, phase 1).
2. **Data**: trace input to storage for the main journeys; note where validation, authorization and transformation happen (phase 2).
3. **Logic and flow**: concurrency, error handling, external calls, dead code (phase 3).
4. **Score** each of the eight domains and look for chains across domains (`references/scoring-and-report.md`).
5. **Plan**: group findings into remediation phases by priority, each item with an owner layer and an effort estimate (phase 4).
6. **Report** with the template, including coverage: what was read, what was run, what was skipped.

For a large repository, split phases 1 to 3 by domain and run them in parallel if your environment supports subagents, then merge
the results into one report with one scoring scale.

## Which reference

| Task | Read |
| --- | --- |
| The four phases: commands for structure, data flow tracing, logic and concurrency checks, dead code tools | `references/dissection.md` |
| Domain weights, the score formula, cross-domain chains, priority bands and the report template | `references/scoring-and-report.md` |

Related skills: `security-review` for a deep vulnerability pass, `ts-dev`, `go-dev` and `python-best-practices` for language-level
review checklists, `database-design` for schema and query findings, `design-doc` for the design note a large remediation needs.
