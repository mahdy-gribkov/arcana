# Project setup with uv

## Contents
- Layout
- pyproject.toml
- uv commands
- Installing uv

## Layout

```text
myproject/
  pyproject.toml
  uv.lock                  committed
  .python-version          written by `uv python pin`
  src/
    myproject/
      __init__.py
      __main__.py          `python -m myproject`
      cli.py
      models.py
      services/
        __init__.py
        users.py
  tests/
    conftest.py
    test_models.py
    services/
      test_users.py
```

The `src/` layout stops tests from importing the working copy by accident: tests import the installed package, the same way users do.
Use it for anything that is packaged or imported. A single-file script can stay flat and declare its dependencies inline (PEP 723
`# /// script` block, run with `uv run script.py`).

## pyproject.toml

```toml
[project]
name = "myproject"
version = "0.1.0"
requires-python = ">=3.14"
dependencies = [
    "httpx>=0.28",
    "pydantic>=2.12",
]

[project.scripts]
myproject = "myproject.cli:main"

[dependency-groups]
dev = ["ruff", "mypy", "pytest", "pytest-asyncio", "pytest-cov"]

[build-system]
requires = ["uv_build>=0.13,<0.14"]
build-backend = "uv_build"
```

- `uv init --package myproject` writes this shape, including the current `uv_build` range; keep what it generates.
- Runtime dependencies use lower bounds; the lockfile pins exact versions. Do not pin `==` in `[project]` for a library.
- `[dependency-groups]` (PEP 735) holds development tools; they are not published with the package.
- Tool settings (ruff, mypy, pytest, coverage) live in the same file; see `linting-config.md`.

## uv commands

```bash
uv init --package myproject && cd myproject   # project with src layout and a build backend
uv python pin 3.14                            # write .python-version; uv downloads the interpreter if needed
uv add httpx pydantic                         # runtime dependency, updates pyproject.toml and uv.lock
uv add --dev ruff mypy pytest                 # development group
uv sync --locked                              # install exactly the lockfile; fails if it is out of date (use in CI)
uv run pytest                                 # run inside the project environment, no activation needed
uv lock --upgrade-package httpx               # upgrade one dependency deliberately
uvx ruff check .                              # run a tool once without adding it to the project
uv build                                      # sdist and wheel into dist/
```

Commit `uv.lock`. In CI, `uv sync --locked` fails when someone changed `pyproject.toml` without updating the lock, which is the point.

## Installing uv

Use a package manager (`brew install uv`, `winget install --id=astral-sh.uv`, `pipx install uv`) or the standalone installer from the
official installation page (docs.astral.sh/uv/getting-started/installation/), read before running. In Docker, copy the binary from the
official image with a pinned tag (`COPY --from=ghcr.io/astral-sh/uv:<version> /uv /uvx /bin/`).
