# Changelog

## 5.1.0 (2026-12-17)

Every skill refined, and the first npm release of the 5.x line. 5.0.0 was tagged but never reached npm (its publish
run failed in the security scan) and 5.0.1 was never tagged; this entry holds its notes. Read 5.0.0 below for the
breaking changes. No skill or command was added or removed.

### Changed
- **All 22 skills refined.** Each description states what the skill does, when to use it and when not (naming the
  neighbouring skill). Long SKILL.md bodies are cut to rules, one BAD/GOOD pair, a numbered workflow and a reference
  table (for example security-review 349 to 67 lines, nextjs-16 494 to 104); detail moved to one-level `references/`.
  Redundant frontmatter (`user-invocable: true`, unused `argument-hint`) is gone. Content owned by one skill is no
  longer repeated in another.
- Facts checked against official docs and package metadata on 2026-11-16: WCAG 2.2 AA, OWASP Top 10 2025, RFC 9700,
  RFC 9457 and RFC 9745, Next.js 16.3, Tailwind v4.2 (`inset-s-*`), PostgreSQL 18, Prisma 7, Python 3.15, pytest 9,
  Go 1.25 to 1.27, TypeScript 6 and 7, current GitHub Actions majors and container base image tags, the Cloudflare
  Vitest plugin, and the Anthropic and OpenAI SDKs (no hardcoded model IDs or prices).
- Examples use neutral names throughout.
- `.claude-plugin/marketplace.json` descriptions match the refined SKILL.md descriptions.
- Author address is `mahdyg@sporesec.com`; the README author line carries the full name in English and Hebrew.
- The CLI banner leads with the SporeSec wordmark and a small `arcana` tool label, in SporeSec design system v2 colors;
  `--help` ends with a short SporeSec note that invites a talk.
- `RELEASING.md` installs the skill script Python requirements into a project-local `.venv` before the gates.
- README badges, the `new-skill` label and the CLI spinner use the v2 lime instead of amber; the CI badge keeps its
  status color. `.github/labels.yml` names match the labels the issue templates and `release.yml` use.
- The publish workflow stops before the gates when the tag is not `v` plus the `cli/package.json` version.

### Added
- nextjs-16 eval `keep-edge-middleware` (keep `middleware.ts` when the app needs the Edge runtime or the host adapter
  lacks Node.js proxy support); the testing evals are renamed and rewritten with neutral examples.
- database-design `lint-migration.sh` has a Node test.

### Fixed
- Skill advice that was wrong: the OAuth callback accepted a missing `state`; the cursor pagination example skipped
  rows (now keyset on a unique tuple); the "large text" contrast definition; Tailwind error text `red-500` failed AA
  contrast (now `red-700`); a plain double-submit CSRF example; bcrypt as the password default (now Argon2id); a
  `sync.Map` recommendation; a `grep -oP` dead-code loop that fails on macOS; `gitleaks detect` (now `gitleaks git`);
  stealth plugins and fingerprint spoofing in scraping-automation (removed; honest User-Agent).
- database-design `lint-migration.sh` rewritten: `file:line` output, exit codes 0, 1 and 2, checks for
  `CONCURRENTLY` and `NOT VALID` foreign keys; the old `sed s/up/down/g` bug and exit codes over 255 are gone.
- bugbounty-report builds its AWS key test fixture at run time, so a gitleaks scan of `skills/` is clean.
- `scripts/security-scan.sh` scans tracked files only, never generated output such as `cli/coverage/` (this failed the
  5.0.0 publish run).
- go-dev eval rubric: the table test must not discard an error, and a fuzz target that only checks for panics may (in
  the v5.0.0 tag, missing from its notes).
- `CITATION.cff`: `cff-version` is the schema version 1.2.0 and `version` is the release; a release test pins both.
- `arcana export --sbom` writes valid SPDX 2.3 JSON: document `SPDXID`, `creationInfo` (created, creators), a
  `DESCRIBES` relationship per skill, and per package `SPDXID`, `versionInfo`, `downloadLocation`, supplier, licence
  and the lockfile hash as a SHA256 checksum. The old SPDX-lite keys (`createdAt`, package `version`, `source`,
  `hash`) are gone. The namespace is a UUID under the GitHub repo instead of `arcana.dev`. A test validates the
  output against the official SPDX 2.3 JSON schema.

### Removed
- The dead `cli/esbuild.config.mjs` and the direct `esbuild` dev dependency (`tsc` builds `dist/`).
- security-review's unreferenced `validate-auth.sh` grep script; the out-of-scope game frame-budget section in
  performance-optimization; ci-cd-pipelines' Unity CI reference.

## 5.0.0 (2026-10-28)

Fewer, deeper, tested skills, and a CLI whose gates can actually fail.

### Breaking
- **74 skills cut to 22.** Removed the game development, mobile, cloud-vendor and other long-tail skills, and every
  skill with third-party or unclear licence terms (docx, xlsx, frontend-design, skill-creator, frontend-code-review,
  remotion-best-practices, code-reviewer, update-docs, fullstack-developer, notebooklm-research). They remain at tag
  `v4.0.0`.
- **Renamed by replacement:** `ts-dev` replaces `typescript` and `typescript-advanced`; `go-dev` replaces `golang-pro`
  and `go-linter-configuration` (golangci-lint v2); `testing` replaces `testing-strategy` and `playwright-testing`;
  `design-doc` replaces `doc-generation` and `spec-driven-dev`.
- **marketplace.json** follows the documented Claude Code schema: skill relations live in each entry's
  `metadata.arcana`, `author` is an object, and the self-assigned `verified` flag is gone (trust now follows the
  serving repo). Every entry version follows the release version.

### Added
- New skills: `ts-dev`, `go-dev`, `testing`, `bugbounty-report`, `design-doc`, each with references, tested scripts
  where a step is mechanical, and eval cases.
- Eval cases (`claude plugin eval` format) for every skill: should-fire and should-not-fire.
- `validate --cross` blocks skill-level licence files, `license:` fields, "All rights reserved" notices and entry
  versions that differ from `metadata.version`.
- `pnpm run ci` runs the exact CI gate set locally; `scripts/check-skills.sh` is the one skill-gate script.

### Fixed
- Frontmatter is parsed as strict YAML (agents use real YAML loaders); `--fix` no longer writes unquoted colons; CRLF
  files parse.
- The audit score credits `scripts/` and `references/` only when SKILL.md references the files.
- The official repo slug has one home and configs that name the retired `medy-gribkov/arcana` are migrated.
- Category and suggestion lists name only existing skills, with a test.
- `install` no longer copies a skill's `evals/` folder.
- Every kept skill reviewed for stale facts (Tailwind v4, WCAG 2.2, Next.js 16, zod v4, Husky v9, RFC 9457 and more),
  with "Use when" triggers and a 500-line cap.
- README lists only real commands and the real skill count, with a test.

### Removed
- `promo/` and the demo GIF, `cli/package-lock.json` (pnpm only), `scripts/test-local.sh`, funding links.

## 4.0.0 (2026-03-07)

Context commands, a modular CLI and the first publish from GitHub Actions. Written from the git history
(`v3.1.0..v4.0.0`) in 5.2.0; the release shipped without an entry. The skill library is unchanged at 74.

### Breaking
- Removed commands: `benchmark`, `compact`, `optimize`, `profile`, `stats`, `team`.

### Added
- Context commands: `curate` (budget-aware skill selection), `compress` (tool-output compression), `remember`,
  `recall` and `forget` (notes kept across sessions), `mcp` (MCP server management), `index` and `load` (a short
  skill index, the full skill on demand).
- The `anthropics/skills` provider, enabled by default.
- `.github/workflows/publish.yml`: a `v*` tag publishes to npm with provenance through npm trusted publishing (OIDC),
  replacing the token-based `npm-publish.yml`.

### Changed
- The command table moved from `cli.ts` into `command-defs.ts`; `command-registry.ts` is gone.
- The CLI uses pnpm; 945 tests across 63 files.
- `@clack/prompts` 1.1.0, `@types/node` 25.3.5.

## 3.1.0 (2026-03-03)

Tagged, never published to npm; 4.0.0 is the next npm release.

Official package hardening: license, security, attribution, discoverability, and release infrastructure.

### License
- **Apache 2.0**: Switched from MIT for stronger attribution protection
- **NOTICE file**: Required by Apache 2.0, credits SporeSec and inspiration projects
- **Trademark clause**: Protects the "Arcana" name under Section 6

### Attribution
- **CITATION.cff**: "Cite this repository" link on GitHub sidebar
- **Acknowledgments**: Credits skills.sh, token-optimizer, notebooklm-skill, notebooklm-py
- **NOTICE file**: Lists all inspiration projects (redistributors must include)

### npm Package
- **Keywords**: Expanded from 10 to 23 (all platforms, languages, categories)
- **Funding field**: "Fund this package" appears on npmjs.com
- **Author object**: Includes SporeSec URL and email
- **Provenance**: All future publishes via GitHub Actions (SLSA attestation)

### GitHub Configuration
- **release.yml**: Auto-generated release notes with categorized changelog
- **labels.yml**: Standard labels (breaking-change, new-skill, feature, bug, security)
- **RELEASING.md**: Version bump protocol, pre-release checklist, post-release steps

### Security
- **SECURITY.md**: Added supported versions table, SporeSec contact, built-in security reference
- **.gitignore**: Added secrets patterns (*.pem, *.key, credentials.json), build artifacts

### Documentation
- **README.md**: Full rewrite with expanded CLI commands, acknowledgments, branding
- **banner.svg**: Updated skill count from 58 to 74
- **CHANGELOG.md**: Added missing entries for v3.0.0 through v3.0.3

---

## 3.0.3 (2026-03-03)

NotebookLM research skill, 74 total skills.

### New Skill
- **notebooklm-research**: Playwright automation client for Google NotebookLM via CDP
  - Bundled scripts: `notebooklm_client.py` (6 subcommands), `setup_chrome.py`
  - Commands: `status`, `list`, `create`, `add-source`, `query`, `generate`
  - Sources: URLs, PDFs, YouTube, raw text
  - Artifacts: slides, infographics, quizzes, flashcards, reports, data tables, mind maps, video
  - Anti-detection: human-like typing (25-75ms/char), real Chrome via CDP

---

## 3.0.2 (2026-03-03)

UX overhaul: backup safety, health loop, token budget, breadcrumbs.

### Safety
- **Backup before uninstall**: Skills backed up to `~/.arcana/backups/{name}_{timestamp}/`
- **Dry-run preview**: Shows directory path, file count, and size before uninstall confirm
- New utility: `backup.ts` with `backupSkill()` and `pruneOldBackups()`

### Interactive UX
- **Health check loop**: Stays on health screen after fixes, re-runs checks automatically
- **Token budget dashboard**: Visual progress bar showing context window usage
- **Breadcrumb navigation**: Browse > Category, Your skills > Category, Search > Results
- **Better menu labels**: "Your skills", "Browse marketplace", "Health check", "Token budget"
- **Skill detail**: Token estimate (~X.XK tokens), grouped sections with visual hierarchy

### Testing
- **524 tests** across 53 files (was 500)

---

## 3.0.1 (2026-03-02)

Validation overhaul, cross-validation, quality gate.

### Validation
- **Cross-validation** (`--cross`): Orphan detection, description drift, companion validation
- **Quality gate** (`--min-score N`): Blocks skills below audit threshold
- **CI integration**: `validate --all --cross --min-score 40` in ci.yml

### Bug Fixes
- Fixed ESLint `no-useless-assignment` in quality.ts
- Removed 3 `curl | sh` patterns in go-linter-configuration skill

---

## 3.0.0 (2026-03-02)

Breaking release: tech stack refresh, 73 skills, renamed nextjs skill.

### Breaking Changes
- **nextjs-15 renamed to nextjs-16**: Reflects Next.js 16 with Turbopack and Cache Components
- **Tech versions updated**: Node 24, Go 1.26, Python 3.14, TypeScript 6, React 19.2, Next.js 16

### Skills
- **73 verified skills** across web, backend, DevOps, security, testing, office, game dev
- All skills refreshed for March 2026 ecosystem versions
- **31 total commands**

---

## Earlier versions

1.0.0 to 2.5.0 (2026-02-13 to 2026-02-28) are in the
[changelog at tag v4.0.0](https://github.com/mahdy-gribkov/arcana/blob/v4.0.0/CHANGELOG.md#250-2026-02-28). Those
releases were published as `@mahdy-gribkov/arcana` until 2.2.0, which npm marks deprecated ("Moved to
@sporesec/arcana").
