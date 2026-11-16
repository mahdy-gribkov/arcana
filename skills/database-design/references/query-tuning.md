# Query tuning, transactions and locks

## Contents
- Reading EXPLAIN
- N+1 queries
- Pagination queries
- Transactions and isolation
- Locks, deadlocks and timeouts

## Reading EXPLAIN

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT o.id, o.total_cents
FROM orders o
WHERE o.user_id = 42
ORDER BY o.created_at DESC
LIMIT 20;
```

`ANALYZE` runs the query; wrap a data-changing statement in `BEGIN; ... ROLLBACK;`. Read from the most indented node outwards and look
for:

| Sign | Meaning | Usual fix |
| --- | --- | --- |
| `Seq Scan` on a large table with a selective filter | no usable index | an index matching the filter and sort |
| Nested Loop whose inner side is a `Seq Scan` | the join column is not indexed | index the foreign key |
| `Sort Method: external merge` | the sort spilled to disk | an index that provides the order, or more `work_mem` for that query |
| Hash with `Batches` above 1 | the hash spilled to disk | more `work_mem`, or a narrower join |
| `rows=` estimate far from `actual rows` | stale or missing statistics | `ANALYZE table`; extended statistics for correlated columns |
| `Buffers: shared read` much larger than `hit` | the data is not in cache | a smaller working set, a covering index |
| `Rows Removed by Filter` in the millions | the index finds too many rows | a composite or partial index |

A sequential scan on a small table, or on a query that returns most of the table, is correct.

## N+1 queries

```ts
// BAD: 1 query for users, then 1 per user
const users = await db.user.findMany({ take: 100 })
for (const user of users) {
  user.orders = await db.order.findMany({ where: { userId: user.id } })
}

// GOOD: 2 queries, joined in memory (or one query with a JOIN)
const users = await db.user.findMany({ take: 100 })
const orders = await db.order.findMany({ where: { userId: { in: users.map((u) => u.id) } } })
const byUser = Map.groupBy(orders, (order) => order.userId)
const result = users.map((user) => ({ ...user, orders: byUser.get(user.id) ?? [] }))
```

ORMs offer the same through eager loading: Prisma `include`, Drizzle relational queries (`with`), SQLAlchemy `selectinload` or
`joinedload`, GORM `Preload`. Turn on query logging in development and count queries per request to catch N+1 early.

## Pagination queries

```sql
-- BAD: no bound
SELECT * FROM logs WHERE level = 'error';

-- Acceptable for small offsets
SELECT id, message, created_at FROM logs
WHERE level = 'error'
ORDER BY created_at DESC, id DESC
LIMIT 50 OFFSET 100;

-- GOOD for deep pages: keyset on a unique tuple, served by an index on (level, created_at DESC, id DESC)
SELECT id, message, created_at FROM logs
WHERE level = 'error' AND (created_at, id) < ($1, $2)
ORDER BY created_at DESC, id DESC
LIMIT 50;
```

The row comparison `(created_at, id) < ($1, $2)` with a unique tie-breaker never skips or repeats rows that share a timestamp.

## Transactions and isolation

| Level (PostgreSQL) | Guarantees | Use for |
| --- | --- | --- |
| Read Committed (default) | each statement sees data committed before it started | most request handlers |
| Repeatable Read | one snapshot for the whole transaction; concurrent update of the same row fails with a serialization error | consistent multi-statement reads such as reports |
| Serializable | the result equals some serial order; conflicts fail with SQLSTATE 40001 | invariants across rows (no double booking, balance rules) |

Code that uses Repeatable Read or Serializable must retry the whole transaction on SQLSTATE `40001` (and `40P01` deadlock), with a
small bounded number of attempts.

Often a single statement removes the need for a stronger level:

```sql
-- Atomic decrement that cannot oversell
UPDATE inventory SET quantity = quantity - 1
WHERE product_id = $1 AND quantity > 0
RETURNING quantity;

-- Insert once, even under concurrent requests
INSERT INTO idempotency_keys (account_id, key) VALUES ($1, $2)
ON CONFLICT DO NOTHING
RETURNING key;
```

Keep transactions short: no network calls, no user waits and no sleeps inside them.

## Locks, deadlocks and timeouts

- Deadlocks come from two transactions locking the same rows in different orders. Lock in a fixed order (sort ids first), or lock all
  rows up front with `SELECT ... FOR UPDATE` ordered by key.
- `SELECT ... FOR UPDATE SKIP LOCKED` lets several workers take jobs from one queue table without waiting on each other.
- Set `lock_timeout` for migrations and `statement_timeout` for request paths, so a blocked query fails fast instead of piling up.
- Find blockers with `pg_stat_activity` joined to `pg_locks`, or `SELECT pid, pg_blocking_pids(pid), query FROM pg_stat_activity WHERE
  wait_event_type = 'Lock';`.
