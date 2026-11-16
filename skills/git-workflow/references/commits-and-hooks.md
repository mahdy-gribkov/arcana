# Commits and hooks

## Contents
- Conventional Commits
- commitlint
- Husky v9
- Lefthook
- Secret scanning before commit
- Hooks are a convenience, CI is the gate

## Conventional Commits

```text
<type>(<optional scope>)<optional !>: <summary in the imperative, no trailing period>

<body: what changed and why, wrapped at about 72 characters>

<footers: BREAKING CHANGE: ..., Refs: #123>
```

- `feat` adds behaviour users see; `fix` corrects it; `refactor` changes structure without behaviour; `perf` makes it faster; `docs`,
  `test`, `build`, `ci`, `style` and `chore` cover the rest.
- The scope is the area touched (`api`, `auth`, `ui`), taken from the repository's existing scopes.
- Release tools (semantic-release, release-please, Changesets with conventional presets) derive versions from these types: `fix` is a
  patch, `feat` a minor, `!` or `BREAKING CHANGE` a major.

## commitlint

```bash
npm install --save-dev @commitlint/cli @commitlint/config-conventional
```

```js
// commitlint.config.js
export default { extends: ['@commitlint/config-conventional'] }
```

Run it in CI too (`npx commitlint --from origin/main --to HEAD`), so commits made with hooks skipped are still checked.

## Husky v9

```bash
npx husky init                                          # creates .husky/ and a "prepare" script
echo 'npx --no -- commitlint --edit "$1"' > .husky/commit-msg
echo 'npx lint-staged' > .husky/pre-commit
```

Husky v9 hook files are plain shell scripts; the `husky add` command and the `husky.sh` sourcing line of v8 are gone.
`lint-staged` runs formatters and linters on the staged files only.

## Lefthook

A single binary with parallel hooks; works for any language.

```yaml
# lefthook.yml
pre-commit:
  parallel: true
  commands:
    format:
      glob: "*.{js,ts,tsx,json,md}"
      run: npx prettier --write {staged_files}
      stage_fixed: true
    lint:
      glob: "*.{js,ts,tsx}"
      run: npx eslint {staged_files}
    secrets:
      run: gitleaks git --pre-commit --staged --redact

commit-msg:
  commands:
    commitlint:
      run: npx commitlint --edit {1}

pre-push:
  commands:
    test:
      run: npm test
```

```bash
npm install --save-dev lefthook && npx lefthook install
```

`stage_fixed: true` re-stages files the formatter changed. Keep `pre-commit` fast (seconds); move whole-project type checks and tests
to `pre-push` or CI.

## Secret scanning before commit

`gitleaks git --pre-commit --staged` scans what is about to be committed (gitleaks 8.19 and newer; the older `protect` and `detect`
commands are deprecated). The pre-commit framework hook is:

```yaml
# .pre-commit-config.yaml
repos:
  - repo: https://github.com/gitleaks/gitleaks
    rev: v8.30.1
    hooks:
      - id: gitleaks
```

Enable the hosting platform's push protection as well; a local hook only protects machines where it is installed.

## Hooks are a convenience, CI is the gate

Anyone can skip hooks (`--no-verify`) or never install them. Every check a hook runs must also run in CI on the pull request, and
branch protection must require it. Never tell someone to bypass a hook to get a commit through; fix what it reports.
