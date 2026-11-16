# Backend performance

Query plans, indexes, N+1 fixes and pool sizing for the database itself are in the `database-design` skill. This file covers what sits
around the database.

## Contents
- Where the time goes
- HTTP and CDN caching
- Application caches (Redis, in-process)
- Memory leaks in Node.js
- Outbound calls and pools
- Queues

## Where the time goes

Time one slow request end to end before changing anything: server timing headers (`Server-Timing`), tracing spans (OpenTelemetry), or
log lines with durations around each I/O call. The usual order of cost: sequential awaits that could run together, repeated queries
(N+1), uncached remote calls, large JSON serialization, synchronous CPU work on the event loop.

```ts
// BAD: three independent reads in sequence
const user = await getUser(id)
const orders = await getOrders(id)
const flags = await getFlags(id)

// GOOD: run them together
const [user, orders, flags] = await Promise.all([getUser(id), getOrders(id), getFlags(id)])
```

## HTTP and CDN caching

```text
# Hashed static assets: cache forever
Cache-Control: public, max-age=31536000, immutable

# Public data that may be a little stale: shared caches for 60 s, then serve stale while refreshing
Cache-Control: public, max-age=0, s-maxage=60, stale-while-revalidate=300

# Per-user responses: never in a shared cache
Cache-Control: private, no-cache

# Secrets and one-time data
Cache-Control: no-store
```

- `s-maxage` applies to shared caches (CDN) only; `max-age` applies to browsers too.
- Send `ETag` or `Last-Modified` so revalidation returns `304 Not Modified` without a body.
- A response that varies by a header (`Accept-Language`, `Authorization`) needs `Vary`, or the CDN serves one user's version to another.
- Never put a response that depends on cookies or auth in a shared cache.

## Application caches (Redis, in-process)

Cache-aside with a TTL and a lock against a stampede on a cold key:

```ts
const LOCK_TTL_SECONDS = 10

export async function cached<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  const hit = await redis.get(key)
  if (hit !== null) return JSON.parse(hit) as T

  const gotLock = await redis.set(`lock:${key}`, '1', 'EX', LOCK_TTL_SECONDS, 'NX')
  if (gotLock !== 'OK') {
    await new Promise((resolve) => setTimeout(resolve, 50))
    return cached(key, ttlSeconds, load)        // another worker is loading; read its result
  }
  try {
    const value = await load()
    await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds)
    return value
  } finally {
    await redis.del(`lock:${key}`)
  }
}
```

- Bound the retry (a counter or a deadline) in production code so a stuck lock cannot recurse forever.
- The unconditional `del` is acceptable here because a lost lock only costs one duplicate load. A lock that guards correctness stores
  a random token and deletes only when the token still matches (a short Lua script), or simply lets the key expire.
- Invalidate on write (delete the key in the same code path that changes the data) and keep a TTL as the safety net.
- Treat a value that fails to parse as a miss: delete it and reload.
- In-process caches need a size bound: `new LRUCache({ max: 1000, ttl: 5 * 60_000 })` from `lru-cache`. An unbounded `Map` is the most
  common Node.js memory leak.

## Memory leaks in Node.js

Usual causes:
1. Unbounded maps and caches keyed by request data.
2. Event listeners added per request and never removed. Pass an `AbortSignal` (`addEventListener(type, fn, { signal })`) and abort it.
3. Timers and intervals that are never cleared.
4. Closures that keep a large object alive (a request body captured by a long-lived callback).
5. Promises that never settle and keep their scope alive.

Find it with two heap snapshots under load, compared in Chrome DevTools (steps in `profiling-guide.md`). Grow the container limit only
after the growth is explained.

## Outbound calls and pools

- Reuse one HTTP agent or client per process so connections are kept alive; Node.js `fetch` (undici) pools per origin by default.
- Every outbound call has a timeout (`AbortSignal.timeout(ms)` with a named constant) and a bounded retry with backoff for idempotent
  requests only.
- Size database pools from the database's connection limit divided by the number of app instances; details in `database-design`.

## Queues

Work the response does not need (email, webhooks out, image processing, analytics) goes to a durable queue: BullMQ (Redis), a cloud
queue (SQS, Pub/Sub, Cloudflare Queues) or Celery in Python. Every consumer is idempotent, because delivery is at least once. Set a
retry limit and a dead-letter queue, and alert on its depth.
