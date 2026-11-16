# Schema and indexes

## Contents
- Normalization and when to break it
- Keys and types
- B-tree indexes and column order
- Partial, covering and expression indexes
- GIN for jsonb, arrays and full-text search
- Finding missing and unused indexes
- SQLite specifics

## Normalization and when to break it

Normalize to third normal form by default: every column depends on the key, the whole key, and nothing but the key.

```sql
-- BAD: the same customer's name and email repeated on every order row; an email change must touch every order
CREATE TABLE orders (id bigint PRIMARY KEY, customer_name text, customer_email text, total_cents bigint);

-- GOOD: one row per customer, referenced by key
CREATE TABLE customers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE
);
CREATE TABLE orders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers (id),
  total_cents bigint NOT NULL CHECK (total_cents >= 0)
);
CREATE INDEX orders_customer_id_idx ON orders (customer_id);
```

Copy data on purpose when history must not change: an order keeps the shipping address and unit price as they were at checkout.

Denormalize only for a measured read problem, and keep one source of truth:

- A materialized view for dashboards (`REFRESH MATERIALIZED VIEW CONCURRENTLY` needs a unique index on the view).
- A generated column for a derived value (`full_name text GENERATED ALWAYS AS (first_name || ' ' || last_name) STORED`).
- A counter column maintained in the same transaction as the change, when counting on read is too slow.

## Keys and types

| Need | Type |
| --- | --- |
| Surrogate key | `bigint GENERATED ALWAYS AS IDENTITY` (prefer over `serial`), or `uuid` when ids are created outside the database; time-ordered UUIDv7 keeps index locality (`uuidv7()` is built in from PostgreSQL 18) |
| Instant in time | `timestamptz` (stored as UTC) |
| Calendar date | `date` |
| Money | `numeric(12,2)` or integer minor units (`bigint` cents); never `float` or `real` |
| Short text with a limit | `text` with a `CHECK (char_length(x) <= n)`; `varchar(n)` is equivalent in PostgreSQL |
| Enumerated state | a `CHECK (status IN (...))` or a lookup table; PostgreSQL `enum` types are hard to change later |
| IP address | `inet` |
| Semi-structured payload | `jsonb` |

Name constraints and indexes predictably (`orders_customer_id_fkey`, `orders_customer_id_idx`) so migrations can refer to them.

## B-tree indexes and column order

```sql
CREATE INDEX orders_user_id_created_at_idx ON orders (user_id, created_at DESC);
-- serves: WHERE user_id = $1
--         WHERE user_id = $1 AND created_at > $2
--         WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20
-- does not serve: WHERE created_at > $2 alone
```

Put equality columns first, then the range or sort column. One composite index often replaces several single-column ones. Every index
costs write time and space; drop the ones nothing uses.

## Partial, covering and expression indexes

```sql
-- Partial: index only the rows queries ask for
CREATE INDEX jobs_pending_created_at_idx ON jobs (created_at) WHERE status = 'pending';

-- Covering: answer the query from the index alone (index-only scan)
CREATE INDEX orders_user_recent_covering_idx ON orders (user_id, created_at DESC) INCLUDE (total_cents, status);

-- Expression: match the expression the query uses
CREATE INDEX users_email_lower_idx ON users (lower(email));
-- used by: WHERE lower(email) = lower($1)
```

A partial index is used only when the query's `WHERE` implies the index predicate. For case-insensitive uniqueness, use a unique
expression index on `lower(email)` (or the `citext` type).

## GIN for jsonb, arrays and full-text search

```sql
CREATE INDEX products_attributes_gin ON products USING gin (attributes jsonb_path_ops);
-- WHERE attributes @> '{"color": "red"}'

ALTER TABLE articles ADD COLUMN search tsvector
  GENERATED ALWAYS AS (to_tsvector('english', coalesce(title, '') || ' ' || coalesce(body, ''))) STORED;
CREATE INDEX articles_search_gin ON articles USING gin (search);
-- WHERE search @@ websearch_to_tsquery('english', $1)
```

`pg_trgm` with a GIN or GiST index serves `ILIKE '%term%'` and fuzzy matching.

## Finding missing and unused indexes

```sql
-- Tables read mostly by sequential scans
SELECT relname, seq_scan, seq_tup_read, idx_scan
FROM pg_stat_user_tables
ORDER BY seq_tup_read DESC
LIMIT 20;

-- Indexes never used since statistics were last reset (check every replica before dropping)
SELECT schemaname, relname, indexrelname, idx_scan
FROM pg_stat_user_indexes
WHERE idx_scan = 0 AND indexrelname NOT LIKE '%_pkey';
```

`pg_stat_statements` ranks queries by total time; start with the top few.

## SQLite specifics

```sql
PRAGMA journal_mode = WAL;     -- readers do not block the writer
PRAGMA busy_timeout = 5000;    -- wait instead of failing at once with SQLITE_BUSY
PRAGMA foreign_keys = ON;      -- off by default, per connection
PRAGMA synchronous = NORMAL;   -- safe with WAL; FULL for the strictest durability
```

- One writer at a time. Start write transactions with `BEGIN IMMEDIATE` to take the write lock up front and avoid lock upgrade
  failures.
- `CREATE INDEX` holds the write lock for its whole duration; build large indexes off-peak.
- `STRICT` tables enforce column types; without it, SQLite accepts any type in any column.
- `WITHOUT ROWID` suits narrow tables keyed by a text or composite primary key.
- SQLite fits single-node apps, embedded and edge databases, tests and tools. PostgreSQL fits many concurrent writers, large data,
  rich types, replication and row-level security.
