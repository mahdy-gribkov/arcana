<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/mahdy-gribkov/arcana/master/assets/banner-dark.svg"/>
    <img src="https://raw.githubusercontent.com/mahdy-gribkov/arcana/master/assets/banner.svg" alt="Arcana: context intelligence for AI coding agents" width="800"/>
  </picture>
</p>

<p align="center">
  <strong>Context intelligence for AI coding agents.</strong><br/>
  22 focused, tested skills, served read-only to your agent over MCP.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@sporesec/arcana"><img src="https://img.shields.io/npm/v/@sporesec/arcana?style=for-the-badge&labelColor=1D2521&color=B5E655" alt="npm"/></a>
  <a href="https://github.com/mahdy-gribkov/arcana/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/mahdy-gribkov/arcana/ci.yml?branch=master&style=for-the-badge&labelColor=1D2521" alt="CI"/></a>
  <a href="https://github.com/mahdy-gribkov/arcana/blob/master/LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-B5E655?style=for-the-badge&labelColor=1D2521" alt="Apache 2.0"/></a>
  <a href="#skills"><img src="https://img.shields.io/badge/Skills-22-B5E655?style=for-the-badge&labelColor=1D2521" alt="Skills"/></a>
  <a href="https://www.npmjs.com/package/@sporesec/arcana#provenance"><img src="https://img.shields.io/badge/npm-provenance-B5E655?style=for-the-badge&labelColor=1D2521" alt="npm provenance"/></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/mahdy-gribkov/arcana"><img src="https://img.shields.io/ossf-scorecard/github.com/mahdy-gribkov/arcana?label=OpenSSF%20Scorecard&style=for-the-badge&labelColor=1D2521" alt="OpenSSF Scorecard"/></a>
</p>

Your agent asks Arcana which skills fit the task, reads the one it needs, and follows it. Nothing loads until it is
asked for, so the context stays small. Each skill is a `SKILL.md` that says when to use it, with references for the
detail, tested scripts where a step is mechanical, and eval cases that check it fires when it should.

## Connect your agent

Every client starts the same command, pinned to this release: `npx -y @sporesec/arcana@6.0.1 mcp`. It needs Node.js
22.21.0 or newer on 22, or 24.5.0 or newer (`^22.21.0 || >=24.5.0`).

**Claude Code** (plugin: the skills load natively, and the MCP server adds search and recommendations)

```bash
claude plugin marketplace add mahdy-gribkov/arcana
claude plugin install arcana@arcana
```

Or only the MCP server: `claude mcp add arcana -- npx -y @sporesec/arcana@6.0.1 mcp`

**Claude Desktop**: download
[arcana-6.0.1.mcpb](https://github.com/mahdy-gribkov/arcana/releases/download/v6.0.1/arcana-6.0.1.mcpb) and open it;
Claude Desktop shows an install prompt. The bundle carries the server, its dependencies and the skills. Or add this
to `claude_desktop_config.json`, then restart Claude Desktop.

```json
{
  "mcpServers": {
    "arcana": { "command": "npx", "args": ["-y", "@sporesec/arcana@6.0.1", "mcp"] }
  }
}
```

**Cursor**: paste this link into your browser's address bar to open Cursor's install prompt.

```text
cursor://anysphere.cursor-deeplink/mcp/install?name=arcana&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkBzcG9yZXNlYy9hcmNhbmFANi4wLjEiLCJtY3AiXX0=
```

Or add the same `mcpServers` block as Claude Desktop to `.cursor/mcp.json`.

**VS Code** (GitHub Copilot agent mode)

```bash
code --add-mcp '{"name":"arcana","type":"stdio","command":"npx","args":["-y","@sporesec/arcana@6.0.1","mcp"]}'
```

**Codex CLI**

```bash
codex mcp add arcana -- npx -y @sporesec/arcana@6.0.1 mcp
```

**Gemini CLI** (extension: MCP server plus the skills)

```bash
gemini extensions install https://github.com/mahdy-gribkov/arcana --ref v6.0.1
```

**Devin Desktop** (formerly Windsurf)

```bash
devin mcp add -s user arcana -- npx -y @sporesec/arcana@6.0.1 mcp
```

**Any other MCP client**: command `npx`, arguments `-y @sporesec/arcana@6.0.1 mcp`, transport stdio. Its MCP
Registry name is `com.sporesec/arcana` ([server.json](https://github.com/mahdy-gribkov/arcana/blob/master/server.json)).

## What the server does

Five tools, all read-only. The server reads only the skills bundled in its own package, never your disk and never the
network.

| Tool | What it returns |
|------|-----------------|
| `list_skills` | Every skill with its description, tags and estimated token cost, optionally filtered by tag |
| `search_skills` | Skills ranked by how well their name, tags and description match your words |
| `get_skill` | One skill's `SKILL.md` instructions and the list of its other files |
| `get_skill_file` | One reference, rule or script that `get_skill` listed |
| `recommend_skills` | The best skills for a task and project, filled into a token budget, with the reason for each pick and skip |

`recommend_skills` takes what the agent already knows: the task, the project paths it listed (`package.json`,
`go.mod`, `Dockerfile`) and stack words. Hosts that support the MCP Skills extension also get `skills/list`,
`skills/get` and `skill://` resources with a SHA-256 digest per file.

## Skills

| Category | Skills |
|----------|--------|
| Code quality and review | `codebase-analysis`, `testing`, `git-workflow`, `performance-optimization`, `design-doc` |
| Security | `security-review`, `bugbounty-report`, `oauth-auth` |
| Languages and frameworks | `ts-dev`, `go-dev`, `python-best-practices`, `nextjs-16`, `tailwind-css` |
| APIs, data and AI | `api-design`, `database-design`, `llm-integration`, `scraping-automation` |
| Infrastructure | `docker-kubernetes`, `ci-cd-pipelines` |
| Web quality | `accessibility-wcag`, `i18n-localization`, `seo-meta` |

Version 5 cut the library from 74 broad skills to these 22 deep ones. The removed skills (game development, mobile,
cloud vendors and others) remain in the git history at tag `v4.0.0`.

## Security model

- **Read-only server.** No tool writes, runs a program or opens a network connection; a test fails the build if the
  server's code imports a network, process or file-write module.
- **Bundled skills.** The skills ship inside the npm package, so the server serves the exact bytes that were
  published. `get_skill_file` serves only files listed when the server started, refuses `..`, absolute paths,
  backslashes and symlinks, and refuses a file whose SHA-256 changed since then.
- **Signed releases.** GitHub Actions builds and publishes every release through npm trusted publishing with a
  provenance attestation. To check a release yourself:

```bash
mkdir arcana-check && cd arcana-check && npm init -y
npm install @sporesec/arcana@6.0.1
npm audit signatures
```

Before a release, CI runs the dependency audit, lint, types, tests with coverage, the skill gates in
`scripts/check-skills.sh` (frontmatter, triggers, size, licence, script tests) and `scripts/security-scan.sh`, plus
CodeQL, OpenSSF Scorecard and a gitleaks scan of the full history. The plugin passes
`claude plugin validate . --strict`. How to report a vulnerability:
[SECURITY.md](https://github.com/mahdy-gribkov/arcana/blob/master/SECURITY.md).

## The CLI

The same package is a CLI for people and scripts. It installs skills as files to `~/.agents/skills/`, which Codex and
other agents read natively, and curates a short list per project.

```bash
npm install -g @sporesec/arcana@6.0.1
arcana init                                    # detect the project, write the agent config files
arcana install go-dev testing security-review
arcana curate --budget 40                      # write .arcana/active.md: what fits this project and budget
arcana compress npm test                       # shorter output, same exit code
arcana doctor                                  # check the setup and explain what is wrong
```

| Group | Commands |
|-------|----------|
| Getting started | `init`, `doctor [--fix]` |
| Skills | `list`, `search`, `info`, `install`, `update`, `uninstall`, `recommend`, `diff`, `outdated` |
| Context | `curate`, `compress`, `mcp` |
| Security | `scan [--all]`, `verify [--all]`, `lock [--ci --sbom]` |
| Authoring | `create [--dir --description]`, `validate [--all --fix --cross]`, `audit` |
| Setup | `config`, `providers`, `clean [--yes]`, `import`, `completions` |

`arcana <command> --help` shows the options. Most commands accept `--json`, and all of them respect `NO_COLOR`. Exit
codes: 0 success; 1 failure, invalid input or a declined question; 2 a question with no terminal to answer it (the
message names the flag that answers it, usually `--yes`).

`arcana init` writes the file each agent reads: `CLAUDE.md` (Claude Code), `AGENTS.md` (Codex),
`.cursor/rules/project.mdc` (Cursor), `GEMINI.md` (Gemini CLI), `.windsurfrules` (Windsurf), `AGENT.md`
(Antigravity), `CONVENTIONS.md` and `.aider.conf.yml` (Aider). It asks before it writes; `--yes` takes the defaults.
`arcana clean` only previews until you pass `--yes`.

To remove everything: `arcana uninstall <skill>` for each skill (or delete `~/.agents/skills/`), then
`npm uninstall -g @sporesec/arcana`. CLI settings and caches live in `~/.arcana/`, and each curated project has an
`.arcana/` folder.

## Maintainer

Arcana is built and maintained by Mahdy Lorens Gribkov (מהדי לורנס גריבקוב) at [SporeSec](https://sporesec.com/en),
which builds AI agents and integrations for businesses. Private versions of these skills run its own engineering,
which is why the public ones ship with tests and evals.
[AI agent services](https://sporesec.com/en/services/ai-agents) | [שירותי סוכני AI](https://sporesec.com/he/services/ai-agents)

## Acknowledgments

| Project | What it shaped |
|---------|----------------|
| [skills.sh](https://skills.sh) | Skill discovery and install patterns |
| [token-optimizer](https://github.com/alexgreensh/token-optimizer) | Token budgets, progressive disclosure, backup-first safety |
| [RTK](https://github.com/rtk-ai/rtk) | The tool-output compression pipeline |

## Contributing

See [CONTRIBUTING.md](https://github.com/mahdy-gribkov/arcana/blob/master/CONTRIBUTING.md) and the
[code of conduct](https://github.com/mahdy-gribkov/arcana/blob/master/CODE_OF_CONDUCT.md). Changes per release:
[CHANGELOG.md](https://github.com/mahdy-gribkov/arcana/blob/master/CHANGELOG.md).

## License

[Apache 2.0](https://github.com/mahdy-gribkov/arcana/blob/master/LICENSE). See
[NOTICE](https://github.com/mahdy-gribkov/arcana/blob/master/NOTICE).
