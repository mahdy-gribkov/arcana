# Contributing to Arcana

Issues and pull requests are welcome. Report vulnerabilities through [SECURITY.md](SECURITY.md), never in a public
issue. Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## Development setup

Requirements: Node.js 22.21.0 or newer on 22, or 24.5.0 or newer (`engines.node` in `cli/package.json`; the first
releases with built-in proxy support), pnpm 10 (`corepack enable` picks the version pinned in `cli/package.json`), and
Python 3.13 for the skill script tests.

```bash
git clone https://github.com/mahdy-gribkov/arcana.git
cd arcana
python3.13 -m venv .venv && source .venv/bin/activate
for req in skills/*/scripts/requirements.txt; do python -m pip install -r "$req"; done
cd cli
pnpm install --frozen-lockfile
pnpm run ci
```

`pnpm run ci` is the gate CI runs: lint (oxlint with type-aware rules, `cli/.oxlintrc.json`), dead code (knip), the
format check (oxfmt, `cli/.oxfmtrc.json`), the type check (TypeScript 7.1 `tsc`), the tests with coverage (Vitest),
the build,
`scripts/check-skills.sh` (validate, cross-validate against the marketplace, the audit score floor, every skill
script test) and `scripts/security-scan.sh`. It starts with `pnpm audit`. A pull request is merged only when it passes.
`pnpm run lint:fix` and `pnpm run format` fix most lint and format findings in place.

Run the security scan before every commit with the bundled hook: `git config core.hooksPath scripts/hooks`.

## Pull requests

1. Fork, branch from `master`, keep one concern per pull request.
2. Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), for example
   `fix(compress): keep the wrapped command's exit code` or `docs(readme): ...`.
3. A CLI or MCP server change comes with tests and, when behaviour, tools or flags change, the README and the
   command's `--help` text.
4. Note user-facing changes for the next CHANGELOG.md entry in the pull request description.
5. AI-assisted contributions are fine; you are responsible for every line, and the checklist below applies in full.

## Adding or changing a skill

A skill is a directory `skills/<name>/` with a `SKILL.md`, and optionally `references/`, `scripts/` and `assets/`.

```markdown
---
name: my-skill
description: What the skill does, in one or two sentences. Use when (concrete scenarios and trigger phrases). Not for (the neighbouring skill that covers it).
---

# my-skill

The rules, one BAD/GOOD example, a numbered workflow, and a table pointing at `references/` for detail.
```

The description decides when an agent loads the skill: say what it does, when to use it and when not.

Checklist (the gates enforce the first five):

- [ ] Frontmatter is strict YAML with `name` and `description`; quote a description that contains `": "`
- [ ] The description is 80 to 1024 characters and has a "Use when" clause
- [ ] `SKILL.md` is under 500 lines; detail lives in `references/`, linked from `SKILL.md`
- [ ] The skill scores at least 80 in `arcana audit <name>`
- [ ] No licence file or `license:` field of its own: every skill ships under the repository licence
- [ ] `evals/` has at least two should-fire cases and one should-not-fire case (see `skills/go-dev/evals/`)
- [ ] Every script has a test (`test_*.py` or `*.test.mjs`) and works on macOS, Linux and Windows where it applies
- [ ] `metadata` in `SKILL.md` holds its `tags` (subject first: the language for a language skill), `companions` and
      `conflicts`, and a new skill is named in the README skills table
- [ ] No secrets, personal paths or machine-specific configuration

## Writing style

Short, direct sentences in the active voice. Say what the skill or command does. No em dashes, no emojis.
