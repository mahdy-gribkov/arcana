# Lint, type check, test and hook configuration

Ready-to-copy sections for `pyproject.toml` and `.pre-commit-config.yaml`. Checked against ruff 0.17, mypy 2.4, pytest 9 and
pytest-asyncio 1.x; run `uv lock --upgrade` and `pre-commit autoupdate` rather than copying version numbers from here.

## Contents
- Ruff
- Mypy or pyright
- pytest
- Coverage
- pre-commit
- Commands

## Ruff

```toml
[tool.ruff]
target-version = "py314"
line-length = 100
src = ["src"]

[tool.ruff.lint]
select = [
    "E", "F", "W",   # pycodestyle and pyflakes
    "I",             # import sorting
    "N",             # naming
    "UP",            # pyupgrade: modern syntax for the target version
    "B",             # bugbear
    "A",             # shadowed builtins
    "SIM",           # simplifications
    "RUF",           # ruff-specific
    "ANN",           # missing annotations
    "PT",            # pytest style
    "S",             # bandit security checks
    "C4",            # comprehensions
    "DTZ",           # naive datetimes
    "T20",           # print statements
    "ARG",           # unused arguments
    "ERA",           # commented-out code
    "PL",            # pylint subset
    "PERF",          # performance anti-patterns
    "FURB",          # refurb modernizations
]
ignore = [
    "PLR0913",       # too many arguments: judge case by case in review
]

[tool.ruff.lint.per-file-ignores]
"tests/**/*.py" = ["S101", "ARG", "PLR2004"]   # assert, unused fixtures, magic values in expectations
"scripts/**/*.py" = ["T20"]

[tool.ruff.lint.isort]
known-first-party = ["myproject"]

[tool.ruff.format]
docstring-code-format = true
```

`ANN101` and `ANN102` were removed from ruff; delete them from older configs. Turn on `fix = true` locally only if the team wants
`ruff check` to rewrite files; CI runs without it so a dirty tree fails.

## Mypy or pyright

Pick one for the gate. Running both doubles the noise for little gain.

```toml
[tool.mypy]
python_version = "3.14"
strict = true
warn_unreachable = true
pretty = true

[[tool.mypy.overrides]]
module = ["some_untyped_lib.*"]
ignore_missing_imports = true
```

```toml
[tool.pyright]
pythonVersion = "3.14"
typeCheckingMode = "strict"
reportMissingTypeStubs = false
```

Prefer a typed alternative or a stub package (`types-*`) to `ignore_missing_imports`; list each untyped module by name, never `*`.

## pytest

pytest 9 reads native TOML from `[tool.pytest]`; older versions use `[tool.pytest.ini_options]` with the same keys. Do not use both in
one file.

```toml
[tool.pytest]
minversion = "9.0"
testpaths = ["tests"]
addopts = ["--strict-markers", "--strict-config", "-ra"]
asyncio_mode = "auto"
markers = [
    "slow: long-running tests (deselect with -m 'not slow')",
    "integration: needs external services",
]
filterwarnings = [
    "error",
    "ignore::DeprecationWarning:some_third_party_module",
]
```

Keep coverage out of `addopts` so a single-test run stays fast; CI runs `pytest --cov`.

## Coverage

```toml
[tool.coverage.run]
source = ["src"]
branch = true

[tool.coverage.report]
show_missing = true
fail_under = 90
exclude_also = [
    "if TYPE_CHECKING:",
    "if __name__ == .__main__.:",
    "@overload",
    "raise NotImplementedError",
]
```

Set `fail_under` to what the project holds today and only raise it.

## pre-commit

```yaml
# .pre-commit-config.yaml
repos:
  - repo: https://github.com/astral-sh/ruff-pre-commit
    rev: v0.17.5
    hooks:
      - id: ruff-check
        args: [--fix]
      - id: ruff-format
  - repo: https://github.com/pre-commit/pre-commit-hooks
    rev: v6.0.0
    hooks:
      - id: end-of-file-fixer
      - id: trailing-whitespace
      - id: check-toml
      - id: check-yaml
      - id: check-added-large-files
        args: [--maxkb=500]
      - id: debug-statements
```

Run the type checker in CI and in the editor rather than as a pre-commit hook: the mypy hook runs in an isolated environment without
the project's dependencies unless every one is listed again, which drifts. Git hook managers and commit message linting are covered by
the `git-workflow` skill.

## Commands

```bash
uv run ruff format .               # format
uv run ruff check . --fix          # lint and apply safe fixes
uv run mypy src                    # or: uv run pyright
uv run pytest                      # tests
uv run pytest --cov --cov-report=term-missing
uv run pytest -m "not slow" -k users --lf
```
