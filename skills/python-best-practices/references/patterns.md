# Python patterns

## Contents
- Type hints
- Dataclass or Pydantic
- Errors
- Async
- pytest
- Anti-patterns

## Type hints

```python
from collections.abc import Awaitable, Callable, Iterable, Sequence

from pydantic import BaseModel

def count_words(lines: Iterable[str]) -> dict[str, int]: ...     # accept the abstract type, return the concrete one
def find(items: Sequence[str], key: str) -> int | None: ...

type UserId = int                                               # PEP 695 alias (3.12+)
type Handler[T] = Callable[[T], Awaitable[None]]

def first[T](items: Sequence[T]) -> T | None:                   # PEP 695 generic function
    return items[0] if items else None

class Repository[ModelT: BaseModel]:                            # bounded type parameter
    def get(self, key: str) -> ModelT | None: ...
```

- `typing.List`, `Dict`, `Optional` and `TypeVar` boilerplate are legacy; ruff's `UP` rules rewrite them.
- `typing.Protocol` for structural interfaces at a boundary; `typing.Self` for fluent methods; `typing.override` on overriding methods.
- `TypedDict` for dicts that cross a JSON boundary unchanged, `Literal` for closed string sets, `enum.StrEnum` when the values need
  behaviour.
- `cast()` and `# type: ignore[code]` are escapes at an untyped boundary only, each with a reason.

## Dataclass or Pydantic

| Data | Use |
| --- | --- |
| Arrives from outside: request bodies, files, env, queue messages, third-party responses | Pydantic v2 model (validates and converts) |
| Built by your own code and passed between functions | `@dataclass(frozen=True, slots=True)` (no validation cost) |
| A dict that is serialized unchanged | `TypedDict` |

```python
from dataclasses import dataclass, field
from pydantic import BaseModel, ConfigDict, EmailStr, Field

class SignupRequest(BaseModel):          # boundary: parse once
    model_config = ConfigDict(strict=True, extra='forbid')
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr                      # needs the email extra: pydantic[email]
    age: int = Field(ge=13, le=150)

@dataclass(frozen=True, slots=True)
class User:                              # internal: already valid
    id: int
    name: str
    email: str
    tags: tuple[str, ...] = field(default_factory=tuple)

signup = SignupRequest.model_validate_json(raw_body)   # raises ValidationError with every field problem
```

Settings come from `pydantic-settings` (`BaseSettings`) with required fields and no defaults for values a deployment can forget.

## Errors

```python
class PaymentDeclined(Exception):
    def __init__(self, order_id: str, reason: str) -> None:
        super().__init__(f"payment for order {order_id} declined: {reason}")
        self.order_id = order_id
        self.reason = reason

try:
    receipt = gateway.charge(order)
except GatewayTimeout as err:
    raise PaymentUnavailable(order.id) from err   # keep the cause in the traceback
```

Define a small exception hierarchy per package, raise the specific one, and let callers branch on the type. Never compare exception
message strings.

## Async

- `asyncio.TaskGroup` for concurrent work that must all succeed; `asyncio.timeout(seconds)` (3.11+) around anything that waits on the
  network.
- `asyncio.to_thread(func, *args)` for a blocking call you cannot replace.
- One `httpx.AsyncClient` per process or per unit of work, not per request; it pools connections.
- Cancellation is normal: let `asyncio.CancelledError` propagate; clean up in `finally` or `async with`.
- `asyncio.run(main())` once at the entry point; never nest event loops.

```python
async def load_dashboard(user_id: int) -> Dashboard:
    async with asyncio.timeout(5):
        async with asyncio.TaskGroup() as group:
            profile = group.create_task(fetch_profile(user_id))
            orders = group.create_task(fetch_orders(user_id))
    return Dashboard(profile=profile.result(), orders=orders.result())
```

## pytest

```python
# tests/conftest.py
from collections.abc import AsyncIterator

import pytest
from myproject.db import Database

@pytest.fixture
async def db() -> AsyncIterator[Database]:
    database = Database(":memory:")
    await database.connect()
    yield database
    await database.disconnect()

# tests/services/test_users.py
import pytest
from myproject.db import Database
from myproject.services.users import DuplicateEmail, create_user, normalize_email

async def test_create_user_stores_normalized_email(db: Database) -> None:
    user = await create_user(db, name="Alice", email="Alice@Example.com")
    assert user.email == "alice@example.com"
    assert await db.count_users() == 1

async def test_create_user_rejects_duplicate_email(db: Database) -> None:
    await create_user(db, name="Alice", email="alice@example.com")
    with pytest.raises(DuplicateEmail):
        await create_user(db, name="Alice 2", email="ALICE@example.com")

@pytest.mark.parametrize(
    ("raw", "expected"),
    [("User@Example.com", "user@example.com"), ("  a@b.co ", "a@b.co")],
    ids=["lowercases", "trims"],
)
def test_normalize_email(raw: str, expected: str) -> None:
    assert normalize_email(raw) == expected
```

- Async tests need `pytest-asyncio` with `asyncio_mode = "auto"` (or mark each test). pytest-asyncio 1.x removed the `event_loop`
  fixture.
- Fixtures replace setUp and tearDown; `tmp_path`, `monkeypatch` and `caplog` cover most needs without mocks.
- Assert the outcome (stored rows, returned values, raised type), not that a mock was called.
- Use real dependencies where they are cheap (SQLite in memory, a temporary directory); fake only what you cannot run.

## Anti-patterns

| Instead of | Write |
| --- | --- |
| `def f(items=[])` | `def f(items: list[str] \| None = None)` then `items = [] if items is None else items` |
| bare `except:` or `except Exception: pass` | catch the specific exception; log and re-raise at the boundary |
| `"%s" % x`, `"{}".format(x)` | f-strings (`logging` calls keep `%s` placeholders for lazy formatting) |
| `from module import *` | explicit imports |
| `data["user"]["address"]["city"]` on parsed JSON | a Pydantic model or `TypedDict` |
| `os.path.join`, `open(os.path...)` | `pathlib.Path` and `path.read_text(encoding="utf-8")` |
| `print()` for diagnostics | `logging` (or `structlog`) with a module-level `logger = logging.getLogger(__name__)` |
| module-level mutable globals for state | pass dependencies in; build them in `main()` |
| `datetime.now()` / `utcnow()` | `datetime.now(tz=UTC)`; store and compare aware datetimes |
