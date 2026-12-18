---
name: python-best-practices
description: "Writes, reviews and scaffolds Python 3.14 and newer: strict type hints with PEP 695 generics, uv projects with pyproject.toml and a src layout, ruff lint and format, mypy or pyright in strict mode, dataclasses versus Pydantic v2, asyncio with TaskGroup and timeouts, and pytest with fixtures and parametrize. Use when writing or reviewing a .py file, starting a Python project or package, choosing between a dataclass and a Pydantic model, configuring ruff, mypy, pyright or pytest, or fixing blocking calls in async code. Not for Python Dockerfiles (docker-kubernetes), CI workflows (ci-cd-pipelines), SQLAlchemy schema design (database-design) or other languages."
metadata:
  tags: python
---

# Modern Python

Target Python 3.14 or newer unless `requires-python` says otherwise; then use what that floor allows. Python 3.15 adds explicit lazy
imports (`lazy import x`, PEP 810) and makes UTF-8 the default for file I/O without an `encoding` argument (PEP 686); pass `encoding`
explicitly in code that must behave the same on older versions. Read `pyproject.toml` and the lockfile first and follow the tools the
project already uses.

## Rules

1. **One tool per job**: uv for environments, dependencies and the lockfile; ruff for lint and format; one strict type checker (mypy or
   pyright, not both in CI); pytest for tests.
2. **Types on every function signature.** Built-in generics (`list[str]`), `X | None`, `collections.abc` types for parameters, PEP 695
   syntax (`type Alias = ...`, `def f[T](...)`). `Any` only at an untyped boundary, narrowed immediately.
3. **Parse at the boundary.** External data (requests, files, env, queues) goes through a Pydantic model or an explicit parser once;
   inside, use dataclasses and trust the types.
4. **No blocking calls in async code.** `time.sleep`, `requests`, sync database drivers and large file reads go through
   `asyncio.to_thread` or have an async counterpart. Every network call has a timeout.
5. **Catch specific exceptions.** No bare `except:`; `except Exception` only at a top-level boundary that logs and re-raises or returns
   an error response. Chain with `raise NewError(...) from err`.
6. **Configuration is required, not defaulted.** Read required settings once at startup and fail with the missing name.

## Types and structured concurrency

BAD: old typing aliases, unbounded fan-out, errors swallowed.

```python
from typing import Dict, List, Optional
import asyncio, requests

def fetch_all(urls: List[str]) -> Dict[str, Optional[str]]:
    return {u: requests.get(u).text for u in urls}      # blocking, no timeout
```

GOOD: modern syntax, a shared client, a concurrency cap and a deadline.

```python
import asyncio
from collections.abc import Sequence

import httpx

REQUEST_TIMEOUT_SECONDS = 10.0
MAX_CONCURRENT_REQUESTS = 10

async def fetch_all(urls: Sequence[str]) -> dict[str, str]:
    limit = asyncio.Semaphore(MAX_CONCURRENT_REQUESTS)
    async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT_SECONDS) as client:
        async def fetch(url: str) -> tuple[str, str]:
            async with limit:
                response = await client.get(url)
                response.raise_for_status()
                return url, response.text

        async with asyncio.TaskGroup() as group:       # one failure cancels the rest
            tasks = [group.create_task(fetch(url)) for url in urls]
    return dict(task.result() for task in tasks)
```

`TaskGroup` (3.11+) cancels the siblings and raises an `ExceptionGroup` when a task fails; handle it with `except*`. Use
`asyncio.gather(..., return_exceptions=True)` only when partial results are the goal.

## Workflow

1. Read `pyproject.toml`: `requires-python`, dependencies, ruff, type checker and pytest settings.
2. Write or change the code with full annotations, following the nearest sibling module.
3. Run the gates: `uv run ruff format`, `uv run ruff check`, `uv run mypy src` (or `pyright`), `uv run pytest`.
4. Fix the code, not the config: no new `# type: ignore` or `# noqa` without the rule code and a reason.
5. Report each gate as PASS, FAIL or not run.

## Which reference

| Task | Read |
| --- | --- |
| New project: src layout, `pyproject.toml`, uv commands, dependency groups, scripts | `references/project-setup.md` |
| Type hints, dataclass versus Pydantic, async patterns, pytest fixtures and parametrize, anti-patterns | `references/patterns.md` |
| Full ruff, mypy, pyright, pytest, coverage and pre-commit configuration | `references/linting-config.md` |
