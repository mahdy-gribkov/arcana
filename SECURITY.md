# Security Policy

## Supported versions

| Version | Supported |
|---------|-----------|
| 5.x     | Yes       |
| < 5.0   | No        |

Fixes ship in a new 5.x release. Upgrade with `npm install -g @sporesec/arcana@latest`, or with
`claude plugin update <skill>@arcana` for skills installed through the Claude Code marketplace.

## Reporting a vulnerability

Do not open a public issue, pull request or discussion for a vulnerability.

1. Preferred: [report it privately on GitHub](https://github.com/mahdy-gribkov/arcana/security/advisories/new)
   (Security tab, "Report a vulnerability").
2. Or email security@sporesec.com.

Include the affected skill or CLI command and version, steps to reproduce, and the impact you see.

You get an acknowledgement within 3 business days. A fix is coordinated with you in a private advisory, and the
advisory is published, with credit if you want it, once a fixed version is on npm. The target from report to public
advisory is 90 days.

## Scope

- Every skill in `skills/`, including its bundled scripts
- The CLI (`cli/`) and the published npm package `@sporesec/arcana`
- The CI and release workflows (`.github/workflows/`)
- `.claude-plugin/marketplace.json`

Examples: command injection or unsafe `eval` in a script or the CLI, path traversal in a file operation, a skill that
tells an agent to do something unsafe, committed secrets, and dependency or release supply-chain issues.

Not in scope: a skill giving wrong but harmless advice (open a bug), and issues in the agent tools or MCP servers
Arcana configures (report those upstream).

## What Arcana checks

- `arcana install` scans each skill's `SKILL.md` and refuses one with critical findings. `--force` overrides that
  only after a yes at a terminal; a piped or CI run never installs it.
- `arcana scan --all` looks for path leaks, injection, secrets and `eval` patterns in installed skills.
- `arcana verify --all` checks installed skills against their SHA-256 hashes in the lockfile; `arcana lock --ci` fails
  when installs differ from it.
- `arcana mcp install` writes pinned package versions and environment variable references, never key values, and
  never rewrites an MCP config file it cannot parse.
- npm releases are published from GitHub Actions through npm trusted publishing with a provenance attestation;
  `npm audit signatures` verifies it.
