# Zero-downtime migrations

During a deploy, old and new application versions run against the same schema. Every migration must work with both. The pattern is
expand, migrate, contract, across separate releases.

## Contents
- Expand, migrate, contract
- Adding a column
- Adding NOT NULL to an existing column
- Renaming a column or table
- Changing a column type
- Indexes and constraints on large tables
- Backfills
- Dropping things
- Tools and the lint script

## Expand, migrate, contract

1. **Expand**: add the new column, table or index. Nothing reads it yet; old code ignores it.
2. **Deploy code that writes both** the old and new shape.
3. **Backfill** existing rows in batches.
4. **Deploy code that reads the new shape** (and still writes both, for rollback).
5. **Contract** in a later release: stop writing the old shape, then drop it.

Each step is its own migration or deploy. A rollback at any point leaves a schema the running code understands.

## Adding a column

```sql
-- Instant in PostgreSQL 11+: a constant default does not rewrite the table
ALTER TABLE users ADD COLUMN marketing_opt_in boolean NOT NULL DEFAULT false;
```

A volatile default (`DEFAULT gen_random_uuid()`, `DEFAULT clock_timestamp()`) rewrites the whole table. `now()` is stable, so it is
evaluated once and stays instant. For a volatile value, add the column nullable, backfill in batches, then add the constraint.

## Adding NOT NULL to an existing column

`ALTER COLUMN ... SET NOT NULL` scans the whole table under an `ACCESS EXCLUSIVE` lock. On a large table, prove it first with a
constraint that validates without blocking writes:

```sql
-- Migration 1: instant, checks only new writes
ALTER TABLE orders ADD CONSTRAINT orders_customer_id_not_null CHECK (customer_id IS NOT NULL) NOT VALID;

-- Migration 2 (after the backfill): scans without blocking reads or writes
ALTER TABLE orders VALIDATE CONSTRAINT orders_customer_id_not_null;

-- Migration 3: PostgreSQL 12+ uses the validated constraint and skips the scan
ALTER TABLE orders ALTER COLUMN customer_id SET NOT NULL;
ALTER TABLE orders DROP CONSTRAINT orders_customer_id_not_null;
```

## Renaming a column or table

Never `RENAME` in one step while code runs. Add the new column, write both, backfill, read the new one, then drop the old one. For a
table, a view with the old name over the new table can bridge one release.

## Changing a column type

Most type changes rewrite the table and block it. Add a new column of the new type, dual-write, backfill, switch reads, drop the old
column. Widening `varchar(n)` to a larger `n` or to `text` is metadata-only in PostgreSQL.

## Indexes and constraints on large tables

```sql
CREATE INDEX CONCURRENTLY orders_status_idx ON orders (status);           -- no write lock; not inside a transaction
ALTER TABLE orders ADD CONSTRAINT orders_customer_fk
  FOREIGN KEY (customer_id) REFERENCES customers (id) NOT VALID;          -- instant
ALTER TABLE orders VALIDATE CONSTRAINT orders_customer_fk;                -- scans without blocking writes
```

A failed `CREATE INDEX CONCURRENTLY` leaves an `INVALID` index; drop it and retry. Set `lock_timeout` (for example `SET lock_timeout =
'5s'`) at the top of a migration so it fails instead of queueing behind a long query and blocking everyone after it.

## Backfills

```sql
-- One batch; repeat until it updates 0 rows. Run from a script, not from the migration transaction.
UPDATE orders SET region = customers.region
FROM customers
WHERE orders.customer_id = customers.id
  AND orders.id IN (SELECT id FROM orders WHERE region IS NULL ORDER BY id LIMIT 5000);
```

Small batches keep locks short and replication lag low. Make the backfill idempotent so it can resume after a failure.

## Dropping things

Drop a column or table only after no deployed code reads or writes it, and after a release has run without it. Keep a backup or an
archive table when the data might be needed. `DROP ... IF EXISTS` keeps a re-run from failing.

## Tools and the lint script

Use the project's tool: Prisma Migrate, Drizzle Kit, Alembic, golang-migrate, Atlas, Flyway, Rails or Django migrations. Some tools
generate `down` migrations; for production, prefer a forward fix over a down migration that drops data.

```bash
bash "${CLAUDE_SKILL_DIR}/scripts/lint-migration.sh" migrations/
```

The script reads `.sql` files and reports, per file and line: `CREATE INDEX` or `DROP INDEX` without `CONCURRENTLY`, `SET NOT NULL`,
`ADD COLUMN ... NOT NULL` without a default, a column added with a volatile default (`gen_random_uuid()`, `clock_timestamp()`), an
identity, serial or stored generated column (each rewrites the table), a `FOREIGN KEY` or `CHECK` added without `NOT VALID`, a `UNIQUE`
or `PRIMARY KEY` constraint not built from a concurrent index (`ADD CONSTRAINT ... USING INDEX`), `RENAME`, column type changes, every
`DROP TABLE` or `DROP COLUMN` (a contract step, `IF EXISTS` or not), and an enum `ADD VALUE` beside other statements (in one transaction
the new value cannot be used until commit). It ignores comments and string literals, exempts statements on a table created earlier in
the same file (a new, empty table needs none of this), and exits 1 when it finds anything. Each hit is a prompt to apply the pattern
above or to state why it is safe: end the line with `-- lint-migration: allow <reason>`.
