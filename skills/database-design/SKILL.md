---
name: database-design
description: "Designs PostgreSQL and SQLite schemas and keeps queries fast and migrations safe: normalization and column types, primary and foreign keys, B-tree, partial, covering and GIN indexes, reading EXPLAIN ANALYZE, N+1 and unbounded queries, zero-downtime migrations, transactions, isolation levels and deadlocks, connection pooling, and ORM usage (Prisma, Drizzle, SQLAlchemy, GORM). Use when designing or changing a table, writing or reviewing a migration, a query is slow, choosing indexes, setting up pooling, or chasing N+1 queries, lock waits or deadlocks. Not for REST or GraphQL contracts (api-design), app-level caching (performance-optimization) or MySQL-specific tuning."
metadata:
  tags: database postgresql sqlite
  companions: security-review
---

# Database design

Scope: PostgreSQL (supported majors 15 to 19 as of December 2026) and SQLite, from a running application's point of view. Read the existing
schema, migrations folder and ORM config before proposing anything; follow the project's migration tool and naming.

## Rules

1. **Constraints live in the database**: primary keys, `NOT NULL`, `UNIQUE`, `CHECK` and foreign keys. Application checks are a second
   layer, never the only one.
2. **Right types**: `timestamptz` for instants, `numeric` or integer minor units for money (never floats), `uuid` or
   `bigint GENERATED ALWAYS AS IDENTITY` for keys, `jsonb` only for data you do not filter on relationally.
3. **Index every foreign key you join or delete through.** PostgreSQL does not create these automatically.
4. **Every query has a bound**: a `LIMIT`, a keyset predicate, or a key lookup. No unbounded `SELECT *` on a growing table.
5. **Migrations are backward compatible with the code still running**: expand, migrate data, switch reads, then contract in a later
   release.
6. **Measure before indexing**: read `EXPLAIN (ANALYZE, BUFFERS)` for the real query with real parameters.

## Foreign key without an index

BAD: the join and every `DELETE FROM users` scan `orders`.

```sql
CREATE TABLE orders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users (id),
  total_cents bigint NOT NULL CHECK (total_cents >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
```

GOOD: an index that serves the foreign key and the common "latest orders for a user" query.

```sql
CREATE INDEX CONCURRENTLY orders_user_id_created_at_idx ON orders (user_id, created_at DESC);
```

`CREATE INDEX CONCURRENTLY` does not block writes but cannot run inside a transaction block, so it goes in its own migration with the
tool's transaction wrapping turned off.

## Workflow

1. **Read** the schema, the recent migrations and the query or ORM call in question.
2. **For a slow query**: capture it with real parameters, run `EXPLAIN (ANALYZE, BUFFERS)`, find the dominant node, fix the query or add
   the narrowest index that serves it, and run the plan again.
3. **For a schema change**: write the expand migration, the backfill (batched), the code change, and the contract migration as
   separate steps; run `bash "${CLAUDE_SKILL_DIR}/scripts/lint-migration.sh" <migrations dir>` on the new files.
4. **For a new table**: keys, types, constraints, the indexes its first queries need, and who deletes its rows.
5. **Verify** on a copy with production-like volume; a plan on ten rows says nothing.

`scripts/lint-migration.sh` flags common unsafe PostgreSQL statements (an index built or dropped without `CONCURRENTLY`, `NOT NULL` added
to an existing column, a constraint validated under a lock, a table rewrite, a rename, a type change, every `DROP`). Each hit is a
question to answer, not an automatic failure; a reviewed line takes `-- lint-migration: allow <reason>`.

## Which reference

| Task | Read |
| --- | --- |
| Normalization, types, keys, index types (B-tree, partial, covering, GIN, expression), SQLite specifics | `references/schema-and-indexes.md` |
| Reading EXPLAIN, N+1, pagination queries, transactions, isolation, locks and deadlocks | `references/query-tuning.md` |
| Zero-downtime migration steps, backfills, adding NOT NULL safely, renames, tools | `references/migrations.md` |
| Prisma 7 driver adapters, Drizzle, SQLAlchemy 2.0, GORM, PgBouncer and serverless pooling | `references/orm-and-pooling.md` |

Related skills: `api-design` for the endpoint contract, `performance-optimization` for caching around the database, `go-dev`,
`python-best-practices` and `ts-dev` for the application code.
