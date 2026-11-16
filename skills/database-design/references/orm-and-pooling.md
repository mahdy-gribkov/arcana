# ORMs and connection pooling

## Contents
- Connection pooling
- Prisma
- Drizzle
- SQLAlchemy 2.0
- GORM

## Connection pooling

Each PostgreSQL connection is a server process with its own memory, so connections are a scarce resource. Size the pool so that
`pool size x app instances` stays below `max_connections` minus a margin for admin and migration sessions.

```go
// Go database/sql: the pool is built in
db.SetMaxOpenConns(20)
db.SetMaxIdleConns(10)
db.SetConnMaxLifetime(30 * time.Minute)   // recycle so a failover or load balancer change is picked up
db.SetConnMaxIdleTime(5 * time.Minute)
```

```ts
// node-postgres
import { Pool } from 'pg'

const pool = new Pool({
  connectionString: requiredEnv('DATABASE_URL'),
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,     // fail fast when the pool is exhausted
})
await pool.query('SELECT id, name FROM users WHERE id = $1', [userId])   // checks out and releases automatically
```

**PgBouncer** in front of PostgreSQL multiplexes many client connections onto a few server connections.

- `pool_mode = transaction` returns the server connection after each transaction; it suits web apps and serverless.
- Session state does not survive between transactions in that mode: `SET` without `LOCAL`, advisory session locks, `LISTEN`, temporary
  tables and `WITH HOLD` cursors break.
- Protocol-level prepared statements work in transaction mode from PgBouncer 1.21 when `max_prepared_statements` is set above zero;
  older versions need the driver's prepared statements turned off.
- Serverless functions should connect through a pooler (PgBouncer, the provider's pooled endpoint, a data proxy) rather than open
  direct connections per invocation.

## Prisma

Prisma 7 requires a driver adapter, and the pool settings belong to the underlying driver, not to the connection URL:

```ts
import { PrismaClient } from './generated/prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'

const adapter = new PrismaPg({ connectionString: requiredEnv('DATABASE_URL'), max: 10 })
export const prisma = new PrismaClient({ adapter })
```

- The datasource URL moved from `schema.prisma` to `prisma.config.ts`; `url`, `directUrl` and `shadowDatabaseUrl` in the schema
  `datasource` block are deprecated.
- Prisma 6 and older took pool size from `?connection_limit=` in the URL.
- Avoid N+1 with `include` or `select` on relations, and use `createMany` and `$transaction([...])` for batches.
- Check the installed major's upgrade guide; the generator output path and client import changed in 7.

```ts
const users = await prisma.user.findMany({
  where: { active: true },
  select: { id: true, name: true, orders: { where: { status: 'COMPLETED' }, orderBy: { createdAt: 'desc' }, take: 5 } },
})
```

## Drizzle

```ts
import { desc, eq, sql } from 'drizzle-orm'

const rows = await db
  .select({ name: users.name, orderCount: sql<number>`count(${orders.id})`.mapWith(Number) })
  .from(users)
  .leftJoin(orders, eq(orders.userId, users.id))
  .where(eq(users.active, true))
  .groupBy(users.id)
  .orderBy(desc(sql`count(${orders.id})`))
  .limit(50)
```

Drizzle Kit generates SQL migrations from the schema (`drizzle-kit generate`); review the SQL before applying it, since a rename can be
generated as drop and add.

## SQLAlchemy 2.0

```python
from sqlalchemy import select
from sqlalchemy.orm import selectinload

stmt = (
    select(User)
    .where(User.is_active.is_(True))
    .options(selectinload(User.orders))   # one extra query for all orders, no N+1
    .limit(50)
)
users = session.scalars(stmt).all()
```

Use the 2.0 style (`select()`, `session.scalars`, `session.execute`), not `session.query()`. `selectinload` suits one-to-many;
`joinedload` suits many-to-one. Alembic autogenerate output needs a review, the same as any generated migration.

## GORM

```go
type Order struct {
	ID         uint      `gorm:"primaryKey"`
	UserID     uint      `gorm:"not null;index"`        // GORM does not index foreign keys on its own
	TotalCents int64     `gorm:"not null"`               // money in integer cents
	Status     string    `gorm:"type:varchar(20);not null;default:'pending'"`
	CreatedAt  time.Time
}

var users []User
err := db.WithContext(ctx).
	Preload("Orders", "status = ?", "completed").
	Where("active = ?", true).
	Limit(50).
	Find(&users).Error
```

- `AutoMigrate` is for development; production schema changes go through reviewed SQL migrations.
- Pass `ctx` with `WithContext` so queries are cancelled with the request.
- Wrap multi-step writes in `db.Transaction(func(tx *gorm.DB) error { ... })` and return the error to roll back.
