# Security Policy

## Supported versions

| Version | Supported |
|---------|-----------|
| 6.x     | Yes       |
| < 6.0   | No        |

Only the latest 6.x release gets fixes. Earlier versions are unsupported and will be deprecated on npm after 6.0.0
is published. Client configs pin an exact version (`npx -y @sporesec/arcana@6.0.0 mcp`), so upgrade by changing the
pin to the new release, with `claude plugin update arcana@arcana` for the Claude Code plugin, or with
`npm install -g @sporesec/arcana@latest` for the CLI.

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
- The MCP server (`arcana mcp`), the CLI (`cli/`) and the published npm package `@sporesec/arcana`
- The CI and release workflows (`.github/workflows/`)
- The client manifests: `.claude-plugin/`, `gemini-extension.json`, `server.json` and `mcpb/manifest.json`

Examples: a way to make the MCP server read a file outside its skills or write anything, command injection or unsafe
`eval` in a script or the CLI, path traversal in a file operation, a skill that tells an agent to do something
unsafe, committed secrets, and dependency or release supply-chain issues.

Not in scope: a skill giving wrong but harmless advice (open a bug), and issues in the agent hosts that run Arcana
(report those upstream).

## What Arcana checks

- `arcana mcp` is read-only and offline: it serves only the skills bundled in its package, never the client's disk or
  the network, and a test fails the build if its code imports a network, process or file-write module.
  `get_skill_file` serves only files listed at start, refuses `..`, absolute paths, backslashes, NUL and symlinks,
  and refuses a file whose size or SHA-256 changed since start.

- `arcana install`, `update`, `import` and the menu scan every file of a skill (`SKILL.md`, references and scripts)
  and refuse one with critical findings. `--force` overrides that only after a yes at a terminal; a piped or CI run
  never installs it.
- `arcana import` refuses a lockfile whose entries name a provider that is not configured on this machine, before it
  fetches anything, and installs a skill only when its files match the lockfile's SHA-256.
- `arcana scan --all` looks for path leaks, injection, secrets and `eval` patterns in installed skills.
- `arcana verify --all` checks installed skills against their SHA-256 hashes in the lockfile; `arcana lock --ci` fails
  when installs differ from it.
- npm releases are published from GitHub Actions through npm trusted publishing with a provenance attestation;
  `npm audit signatures` verifies it.
