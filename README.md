<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/mahdy-gribkov/arcana/master/assets/banner-dark.svg"/>
    <img src="https://raw.githubusercontent.com/mahdy-gribkov/arcana/master/assets/banner.svg" alt="Arcana: context intelligence for AI coding agents" width="800"/>
  </picture>
</p>

<p align="center">
  <strong>Context intelligence for AI coding agents.</strong><br/>
  22 focused, tested skills and a CLI that loads only what your project needs.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@sporesec/arcana"><img src="https://img.shields.io/npm/v/@sporesec/arcana?style=for-the-badge&labelColor=1D2521&color=B5E655" alt="npm"/></a>
  <a href="https://github.com/mahdy-gribkov/arcana/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/mahdy-gribkov/arcana/ci.yml?branch=master&style=for-the-badge&labelColor=1D2521" alt="CI"/></a>
  <a href="https://github.com/mahdy-gribkov/arcana/blob/master/LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-B5E655?style=for-the-badge&labelColor=1D2521" alt="Apache 2.0"/></a>
  <a href="#skills"><img src="https://img.shields.io/badge/Skills-22-B5E655?style=for-the-badge&labelColor=1D2521" alt="Skills"/></a>
  <a href="https://www.npmjs.com/package/@sporesec/arcana#provenance"><img src="https://img.shields.io/badge/npm-provenance-B5E655?style=for-the-badge&labelColor=1D2521" alt="npm provenance"/></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/mahdy-gribkov/arcana"><img src="https://img.shields.io/ossf-scorecard/github.com/mahdy-gribkov/arcana?label=OpenSSF%20Scorecard&style=for-the-badge&labelColor=1D2521" alt="OpenSSF Scorecard"/></a>
</p>

## What it does

Every installed skill costs context on every turn. Load all of them and the context bloats; load none and the agent
does not know your stack. Arcana installs skills, then `arcana curate` writes a short list per project: the skills
that fit its stack and your token budget.

Each skill is a `SKILL.md` that says when to use it, with references for the detail, tested scripts where a step is
mechanical, and eval cases that check the skill fires when it should and stays quiet when it should not.

## Install

Requirements: Node.js 22.12.0 or newer for the CLI. The skills themselves are plain markdown and need nothing.

```bash
# Claude Code: add the marketplace, then install the skills you want by name
claude plugin marketplace add mahdy-gribkov/arcana
claude plugin install go-dev@arcana

# Any agent, skills only, via skills.sh
npx skills add mahdy-gribkov/arcana

# The Arcana CLI: install, curate, compress output, manage MCP servers
npm install -g @sporesec/arcana
```

Then, in a project:

```bash
arcana init          # detect the project, ask which agents to set up, write their config files
arcana install go-dev testing security-review
arcana curate        # write .arcana/active.md in this project: the skills that fit it and your token budget
```

The CLI installs skills to `~/.agents/skills/`. The `CLAUDE.md` and `AGENTS.md` that `arcana init` writes tell Claude
Code and Codex to read `.arcana/active.md`; for other agents, point their rules at that file. `init` asks before it
writes; `--yes` takes the defaults, and without a terminal it needs `--yes`. Skills installed through `claude plugin`
are managed by Claude Code, not by the CLI.

## The CLI

```bash
arcana curate --model gpt-5.4 --budget 40     # 40% of that model's context
arcana curate --include go-dev ts-dev          # force-include skills
arcana compress npm test                       # shorter output, same exit code
arcana remember "use vitest, not jest"         # a note kept across sessions
arcana recall vitest
arcana mcp install context7                    # add an MCP server to your agent config
arcana doctor                                  # check the setup and explain what is wrong
```

| Group | Commands |
|-------|----------|
| Getting started | `init`, `doctor [--fix]` |
| Skills | `list`, `search`, `info`, `install`, `update`, `uninstall`, `recommend`, `diff`, `outdated` |
| Context | `curate`, `compress`, `remember`, `recall`, `forget`, `mcp`, `index`, `load` |
| Security | `scan [--all]`, `verify [--all]`, `lock [--ci]` |
| Authoring | `create [--dir --description]`, `validate [--all --fix --cross]`, `audit` |
| Setup | `config`, `providers`, `clean [--yes --claude-data]`, `export`, `import`, `completions` |

`arcana <command> --help` shows the options. Most commands accept `--json` for scripts, and all of them respect
`NO_COLOR`. Exit codes: 0 success, 1 failure or a declined question, 2 a question with no terminal to answer it.

`arcana clean` only previews until you pass `--yes`, and it touches Claude Code's own data under `~/.claude` only with
`--claude-data`. `arcana mcp install` writes pinned package versions and environment references, never key values.

To remove everything: `arcana uninstall <skill>` for each skill (or delete `~/.agents/skills/`), then
`npm uninstall -g @sporesec/arcana`. CLI settings and caches live in `~/.arcana/`, and each curated project has an
`.arcana/` folder.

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

## Compatibility

Skills are plain markdown with YAML frontmatter. `arcana init` writes the config file each agent reads:

| Agent | Config file |
|-------|-------------|
| Claude Code | `CLAUDE.md` (the plugin marketplace loads skills natively) |
| Codex CLI | `AGENTS.md` |
| Cursor | `.cursor/rules/project.mdc` |
| Gemini CLI | `GEMINI.md` |
| Windsurf | `.windsurfrules` |
| Antigravity | `AGENT.md` |
| Aider | `CONVENTIONS.md` and `.aider.conf.yml` |

## Quality and supply chain

`pnpm run ci` in `cli/` runs what CI runs: dependency audit, lint, format, types, tests with coverage, build, then
`scripts/check-skills.sh` (strict YAML frontmatter, a "Use when" trigger, a 500-line cap, licence and version
checks, the audit score floor, every skill script test) and `scripts/security-scan.sh`. The manifest passes
`claude plugin validate . --strict`.

Every npm release is built and published by GitHub Actions through npm trusted publishing, with a provenance
attestation. `npm audit signatures` checks it after install. CI also runs CodeQL, OpenSSF Scorecard and a gitleaks
scan of the full history. How to report a vulnerability:
[SECURITY.md](https://github.com/mahdy-gribkov/arcana/blob/master/SECURITY.md).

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
| [mem0](https://github.com/mem0ai/mem0) | Cross-session memory |
| [Context7](https://github.com/upstash/context7) | The MCP server for live documentation |

## Contributing

See [CONTRIBUTING.md](https://github.com/mahdy-gribkov/arcana/blob/master/CONTRIBUTING.md) and the
[code of conduct](https://github.com/mahdy-gribkov/arcana/blob/master/CODE_OF_CONDUCT.md). Changes per release:
[CHANGELOG.md](https://github.com/mahdy-gribkov/arcana/blob/master/CHANGELOG.md).

## License

[Apache 2.0](https://github.com/mahdy-gribkov/arcana/blob/master/LICENSE). See
[NOTICE](https://github.com/mahdy-gribkov/arcana/blob/master/NOTICE).
