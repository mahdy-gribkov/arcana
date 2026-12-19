# Changelog

## 6.0.1 (2026-12-19)

Fixes for the interactive menu (bare `arcana`) and for counts that included folders other tools put in the install
folder. No command, flag or MCP tool changed.

### Fixed
- **The menu redraws in place.** On a terminal it runs on the alternate screen and each screen starts clean with a
  one-line header and breadcrumb (`arcana 6.0.1  Your skills > Other`), instead of stacking every finished prompt
  below the last one. Leaving the menu restores the shell screen and scrollback. Result views (health check, CLI
  reference, curate, install, uninstall, update) wait for Enter. Without a terminal, or with `CI=true`, nothing is
  cleared.
- **Counts are Arcana's own installs.** A folder in the install folder counts as installed only when it carries
  `.arcana-meta.json`. The menu status line reads `0/22 arcana skills installed | 15 not installed by Arcana` instead
  of `15/41 installed`: 41 added the anthropics provider's list to the 22 bundled skills, though the menu installs
  from the default provider only. `arcana doctor` (Skills directory, Skill health, Skill sizes) checks Arcana's
  installs only and names other folders in a dim note; `--json` keeps its shape and adds an optional `note` field.
- **Uninstall guard.** Folders Arcana did not install are listed in their own "Not installed by Arcana" group, offer
  no update, and uninstalling one (alone or in "Uninstall multiple") shows a warning and defaults to No. Before, the
  menu removed them without a word (a backup was kept).
- The menu loads each provider's catalog on its own: one offline provider no longer empties the catalog and turns
  on "offline mode".
- "Update to latest" reinstalls from the provider the skill came from, not the default provider.
- "Install all" reports every skill that failed and why; failures were dropped.
- The first-run setup question appears on the first run only.
- CITATION.cff describes 6.0.x (the MCP server, plugin and CLI) instead of the removed cross-session memory.
- SECURITY.md states that the versions before 6.0.0 are deprecated on npm.

## 6.0.0 (2026-12-19)

Arcana is now an MCP server your agent calls. `npx -y @sporesec/arcana@6.0.0 mcp` serves the 22 skills bundled in the
signed npm package, read-only, to Claude Code, Claude Desktop, Cursor, VS Code, Codex, Gemini CLI, Devin Desktop and
any other MCP client. The CLI stays for people and scripts, with fewer commands. This release also carries the work
prepared as 5.2.0, which was never published. Read "Breaking" before you upgrade scripts or CI.

### Breaking
- **`arcana mcp` starts the MCP server** (stdio). `mcp install`, `mcp remove`, `mcp list` and `mcp status` are
  removed. They wrote third-party servers into agent configs from a built-in list, and that list named npm packages
  nobody owned (`@anthropic/mcp-filesystem`, `@anthropic/mcp-memory`): anyone could register those names and the
  next install would run their code. Add other servers with your agent's own command (`claude mcp add`,
  `codex mcp add`).
- **Commands removed:** `remember`, `recall` and `forget` (the notes never reached an agent, and projects with the same
  folder name shared them), `index` and `load` (agents load skill files on demand; `get_skill` and `get_skill_file`
  do it over MCP), and `export` (`arcana lock --sbom` prints the SPDX 2.3 SBOM; `arcana import` reads an
  `arcana-lock.json` and names the fix for a 5.x export file).
- **One Claude Code plugin instead of 22.** The marketplace lists one `arcana` plugin with every skill and the MCP
  server. Remove the old per-skill plugins (`claude plugin uninstall go-dev@arcana` and so on), then
  `claude plugin install arcana@arcana`.
- **Skills ship inside the npm package.** The official provider reads them from the installed package, not from
  GitHub, so `install`, `list`, `info`, `diff` and `update` of official skills need no network. `ARCANA_SKILLS_REF`
  and the `SKILLS_REF_NOT_FOUND` error are gone.
- **Node.js `^22.21.0 || >=24.5.0`** (was `>=22.12.0`). These are the first releases with built-in proxy support in
  `http.Agent` (https://nodejs.org/docs/latest-v22.x/api/http.html#built-in-proxy-support); below them
  `HTTPS_PROXY` was ignored and requests went direct. `arcana doctor` checks the same range.
- **`arcana clean` covers Arcana's own data only:** broken links in `~/.claude/skills` that point into Arcana's install
  folder, and `~/.arcana/cache`, previewed until you pass `--yes`. Other links are listed, never deleted. `--claude-data`, `--trim`, `--aggressive` and `--keep-days` are removed; Claude Code's transcripts and
  session logs belong to Claude Code. `arcana doctor` drops the four checks whose only fix was `clean --claude-data`.
- **`arcana init`** asks one question (curate now; `--yes` accepts it) and no longer offers an MCP server install or a
  global PreCompact hook in `~/.claude/settings.json`. Without a terminal and without `--yes` it exits 2 and writes
  nothing. The aider config uses only documented keys.
- **Exit codes.** Every failure exits 1, including invalid input (an unknown flag or command, a bad skill name or
  flag value), a declined or cancelled question, an unknown skill in `audit`, `scan`, `validate` and `update`, and a
  relative `installDir`. A question with no terminal to answer it exits 2 and changes nothing; the message names the
  flag to pass (usually `--yes`). Ctrl+C exits 130.
- **`arcana curate` writes `.arcana/active.md` in each project** (git-ignored through `.arcana/.gitignore`) instead of
  one global `~/.agents/skills/_active.md`. The old global file is removed once, with a notice on stderr, the first
  time `curate` or an install refresh runs. Install and uninstall refresh only projects that already have the file.
- **`arcana verify` prints `[STALE LOCK]`** for lock entries written by `arcana lock` before 6.0.0 (they hashed
  Arcana's install metadata). The skill is not modified; run `arcana lock` once to rewrite the lockfile.
- Whole-number options (`--budget`, `--limit`, `--min-score` and others) reject anything outside their range:
  "Expected a whole number from X to Y.", exit 1.
- `audit` and `validate` report one quality score: percent of the audit maximum.
- `arcana compress` returns the command's own exit code (128 plus the signal number when killed, 127 when it cannot
  start). Arcana options go before the command; everything after it is passed through unchanged.

### Added
- **MCP server** (`arcana mcp`) on `@modelcontextprotocol/server` 2.6.0, pinned exactly. Five read-only tools with
  input and output schemas: `list_skills`, `search_skills`, `get_skill`, `get_skill_file` and `recommend_skills`
  (ranks skills for the task, files and stack the agent passes, filled into a token budget, with a reason for each
  pick and skip). Hosts with the MCP Skills extension also get `skills/list`, `skills/get` and `skill://` resources
  with a SHA-256 digest per file. One server answers both the 2025 `initialize` handshake and the 2026-07-28
  per-request protocol. Each call logs a named event to stderr with the request id; stdout carries only protocol.
- **Packaging per client**, every one pinned to `@sporesec/arcana@6.0.0`: the Claude Code plugin
  (`.claude-plugin/plugin.json`), an MCP Registry entry (`server.json`, name `com.sporesec/arcana`), a Gemini CLI
  extension (`gemini-extension.json`) and a Claude Desktop bundle, `arcana-6.0.0.mcpb`, built from the npm tarball by
  `scripts/build-mcpb.sh` and attached to the GitHub Release. The README gives the setup
  line for Claude Code, Claude Desktop, Cursor, VS Code, Codex, Gemini CLI and Devin Desktop, and a test fails when
  any pin drifts from `cli/package.json`.
- `arcana lock --sbom` prints the installed skills as an SPDX 2.3 SBOM.
- Third-party provider requests honor `HTTPS_PROXY`, `HTTP_PROXY` and `NO_PROXY`.
- `arcana info` shows the author of official skills.
- `knip` checks for dead code in `pnpm run ci` and CI.

### Security
- **Only a job that runs nothing can publish.** The release workflow runs pip, the dev dependencies, the tests and
  the build in a job without `id-token: write`, then hands the packed tarball and its sha256 to a publish job that
  checks the hash and runs only `npm publish <tarball> --provenance --ignore-scripts`. The design-doc skill's
  `requirements.txt` pins every Pillow file by sha256 and the workflow installs it with `--require-hashes`.
- **The server is read-only and offline.** It reads only the skills bundled in its own package, never the client's
  disk or the network. A test compiles the server and fails if its imports reach a network, process or file-write
  module or if it calls a write API.
- **`get_skill_file` serves only what the server listed at start.** It refuses `..`, `.`, empty segments, absolute
  paths, backslashes and NUL, files outside the skill folder after `realpath`, symlinks (`O_NOFOLLOW`), files over
  256 KiB, and a file whose size or SHA-256 changed since start. A bundle with a symlink or an invalid skill stops
  the server at start.
- **`~/.claude.json` and Cursor's config are no longer written by Arcana** (the third-party installer is gone).
- **One install pipeline.** `install`, `update`, `import` and the menu's install and update all run fetch, security
  scan, conflict check, backup, an atomic folder swap, install metadata and the lock entry through one function. Before
  this, `update`, `import` and the menu update wrote skills with no security scan or conflict check.
- **Arcana no longer overwrites skill folders it did not install.** A folder in `~/.agents/skills` without Arcana's
  `.arcana-meta.json` (hand-written, or from another installer) is skipped by `update --all`, fails `update <name>` and
  `import`, and is replaced by `install --force` only. `update` takes each skill only from the provider that installed
  it; `--provider` limits the run to that provider's skills. Every replaced folder is backed up to `~/.arcana/backups`
  first.
- **`arcana import` trusts no provider the lockfile names.** Every entry's `source` must be a provider configured on
  this machine (`arcana providers`), checked for all entries before the first fetch; before this, any `owner/repo` in a
  downloaded lockfile was fetched from GitHub and installed. Each skill is installed only when its files match the
  lockfile's `hash`.
- The install scan reads every file of a skill, not only `SKILL.md`: references the agent is told to read and scripts
  it is told to run. A finding names its file and line; a medium finding in a script counts as high.
- `install --force` on a skill with a critical scan finding needs a terminal on stdin and stdout and asks (default No).
  A piped or CI run never installs it.
- Arcana writes its own data owner-only: 0600 files, 0700 directories.
- The npm package is published only by the tagged GitHub workflow through npm trusted publishing (OIDC), with a
  provenance attestation, from a commit on `master`, without a dependency cache and after `pnpm audit --prod`.
  `npm audit signatures` checks it after install.
- CI: every action pinned by commit SHA, least-privilege tokens, harden-runner, dependency review on pull requests,
  CodeQL (JavaScript/TypeScript, Python, Actions), OpenSSF Scorecard and a full-history gitleaks scan.
- `semver` 7.8.6 (GHSA-rfgr-cjwv-66j6). `pnpm audit` reports no known vulnerabilities.
- `scripts/security-scan.sh` knows provider token shapes (Anthropic, AWS, GitHub, Stripe, Google, OpenAI), scans every
  tracked text file and anchors its exclusions to exact paths.

### Fixed
- `arcana verify` reported every fresh install as modified: install, lock and verify now share one hash. It also takes
  a list of skill names (`arcana verify ts-dev testing`) and rejects names that are not installed, in JSON mode too.
- `arcana curate` skipped every installed skill and selected nothing. It now ranks the installed skills, resolves
  conflicts among the selected ones and lists the rest with the reason, including how far over budget a skipped
  skill is.
- Ranking: the project's language skill outranks an infra skill that matches one tag; only a skill whose subject is
  the language gets that bonus (not `llm-integration` in every TypeScript repo); a project is TypeScript only with a
  `tsconfig.json`, a `typescript` dependency or a `.ts` file, so JavaScript projects no longer rank TypeScript
  skills; Next.js projects match the `nextjs` tag the skills carry.
- `arcana compress` dropped content lines, stderr and the exit code. It keeps every content line, compresses stdout and
  stderr separately, reads stdin, and keeps the failure report for vitest, jest, go test and npm test. `git status`
  output lists up to 30 files, then "+N more". `--json` adds `exitCode`, `stdout` and `stderr`.
- `arcana create` wrote the description unquoted into YAML, so `: ` or `#` broke it. It now writes valid frontmatter
  into `./skills/<name>` or `--dir <path>`, takes `--description` to skip the prompt, and enforces the validator's
  length range.
- Prompts crashed (exit 13, cursor hidden) without a terminal; they now fail fast with exit 2 and the flag to pass.
- Spinner frames and cursor codes no longer appear in piped or CI output, and Ctrl+C writes its newline to stderr.
- `arcana update <name>` with nothing installed exits 1 instead of reporting success.
- `arcana clean --yes` and `doctor --fix` deleted working relative links in `~/.claude/skills` (the target was resolved
  against the current folder, not the link's) and links other tools made. A link's target is now resolved from its own
  folder, and only a broken link into Arcana's install folder is removed. `uninstall` finds relative links too.
- `arcana clean --yes` exits 1 when a link could not be removed (it exited 0).
- `arcana update` dropped a skill's tags, conflicts, companions and size from its install metadata, so `curate` could
  select two conflicting skills. Every update now writes the provider's metadata, keeping the previous value of a
  field the provider leaves out. `update --json` adds `skipped`, `skippedReasons` and `errors`.
- `arcana uninstall` left the skill in `arcana-lock.json`, so `lock --ci` failed and `import` reinstalled it, and
  `uninstall --json` kept no backup. Every uninstall path (one, several, `--json`, the menu) now backs up, removes the
  folder and its links, and drops the lock entry.
- `arcana diff` no longer reports Arcana's `.arcana-meta.json` as a change.
- Skills from `anthropics/skills` bundle entries list and install instead of being rejected.
- `arcana doctor` tells a missing git identity apart from missing git, and `doctor --fix` keeps an invalid config as
  `config.json.bak` (0600) and writes the defaults atomically, owner-only. `config reset` uses the same path.
- Counts read "1 skill", not "1 skills".

### Changed
- One look in the terminal: one banner, one color switch (`NO_COLOR` and `FORCE_COLOR` respected), status glyphs, and
  errors as `error:` plus a `hint:` line. A mistyped command or flag suggests the closest one. The interactive menu's
  Health check runs `doctor`.
- Flags are consistent: `install -n/--dry-run`, `-j/--json` on `providers` and `clean`. Shell completions (bash, zsh,
  fish) are generated from the command list, so they match the CLI.
- Toolchain: TypeScript 7.1 (native compiler, test files type-checked too), oxlint with type-aware rules replaces
  ESLint, oxfmt replaces Prettier, commander 15.1 and vitest 5.1. CI tests on Node 22.21.0, 24.5.0 and current 24.
- Runtime dependencies: chalk and ora are removed. Colors use `node:util` `styleText`; the spinner is the one from
  `@clack/prompts`. `@modelcontextprotocol/server` and `zod` are added for the server.
- The package: 200 files (81 in `dist`, 115 skill files, README, LICENSE, NOTICE), no `.d.ts`, source maps or eval
  cases. A repo checkout serves the same skill files as the package.
- Skills keep their tags, companions and conflicts in the `metadata` map of their own `SKILL.md`.
- Skills:
  - ts-dev and testing default to TypeScript 7.1 with oxlint type-aware and name their allowed tools.
  - database-design supports PostgreSQL 15 to 19; `lint-migration.sh` ignores comments and string bodies and catches
    more unsafe operations.
  - llm-integration: Anthropic API version 2026-10-21 rejects sampling parameters.
  - bugbounty-report's scanner masks URL passwords, finds more token shapes and does not follow symlinks.
  - git-workflow pairs `--force-with-lease` with `--force-if-includes`.
  - i18n-localization, accessibility-wcag, api-design and codebase-analysis examples corrected.
  - Every scripted skill has an eval that runs its script; design-doc pins Pillow 13.0.0.
- Docs: a README that leads with connecting your agent, SECURITY.md (GitHub private reporting first, 6.x supported),
  CONTRIBUTING.md with setup and a skill checklist, the Contributor Covenant 2.1 and issue forms.

### Removed
- `arcana mcp install|remove|list|status` and its third-party server registry.
- `remember`, `recall`, `forget`, `index`, `load` and `export`, with the memory store.
- `clean --claude-data`, `--trim`, `--aggressive` and `--keep-days`, and doctor's disk usage, orphaned projects,
  session bloat and auxiliary data checks.
- The interactive menu's Token budget screen (curate does that job).
- The write-only `usage.json`, `history.json` and `compression-stats.json` stores under `~/.arcana`. Nothing read them.
- The global `~/.agents/skills/_active.md` (replaced by per-project `.arcana/active.md`).
- The global PreCompact hook that `init` offered.
- The 22 per-skill Claude Code plugins (replaced by the one `arcana` plugin).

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
