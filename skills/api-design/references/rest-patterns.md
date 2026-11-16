# REST patterns

Examples use TypeScript with Express-style handlers and a Prisma-style client; the shapes carry over to other stacks.

## Contents
- URL design
- Cursor pagination
- Offset pagination
- Filtering and sorting
- Versioning and deprecation
- Idempotency keys
- Rate limiting
- Caching headers
- Links between resources

## URL design

```text
GET    /v1/users                    list (paginated)
POST   /v1/users                    create -> 201 + Location: /v1/users/{id}
GET    /v1/users/{userId}           read
PATCH  /v1/users/{userId}           partial update
PUT    /v1/users/{userId}           full replace (client sends the whole resource)
DELETE /v1/users/{userId}           delete -> 204
GET    /v1/users/{userId}/orders    child collection, at most one level of nesting
POST   /v1/orders/{orderId}/cancel  action that is not plain CRUD
```

Path parameters identify a resource; query parameters filter, sort and paginate a collection. Beyond one level of nesting, promote the
child to a top-level collection with a filter (`/v1/orders?userId=...`).

## Cursor pagination

```http
GET /v1/posts?limit=20&cursor=eyJjcmVhdGVkQXQiOiIyMDI2LTAxLTE1VDEwOjAwOjAwWiIsImlkIjoiMTIzIn0
```

```json
{ "data": [], "page": { "nextCursor": "eyJ...", "hasMore": true } }
```

```ts
const MAX_PAGE_SIZE = 100

type Cursor = { createdAt: string; id: string }

function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url')
}

function decodeCursor(raw: string): Cursor | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
    return cursorSchema.parse(value)        // zod: { createdAt: string datetime, id: string }
  } catch {
    return null                             // the handler answers 400 with a problem document
  }
}

export async function listPosts(limit: number, cursor: Cursor | null) {
  const take = Math.min(Math.max(limit, 1), MAX_PAGE_SIZE)
  const rows = await db.post.findMany({
    take: take + 1,                          // one extra row tells us whether another page exists
    where: cursor
      ? { OR: [{ createdAt: { lt: new Date(cursor.createdAt) } }, { createdAt: new Date(cursor.createdAt), id: { lt: cursor.id } }] }
      : undefined,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],   // the id makes the order total, so no row is skipped or repeated
  })
  const page = rows.slice(0, take)
  const last = page.at(-1)
  return {
    data: page,
    page: { hasMore: rows.length > take, nextCursor: rows.length > take && last ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id }) : null },
  }
}
```

- The cursor is opaque to clients but validated by the server; a bad cursor is a 400, not a 500.
- Order by a unique key or a tuple ending in one. Ordering by a non-unique column alone skips or repeats rows at page edges.
- An index on the same tuple (`(created_at DESC, id DESC)`) makes each page an index seek; see `database-design`.

## Offset pagination

```json
{ "data": [], "page": { "number": 3, "size": 25, "totalItems": 1234, "totalPages": 50 } }
```

Use it only when users jump to arbitrary pages (admin tables, search results). Large offsets scan and discard rows, and concurrent
inserts shift items between pages. A `COUNT(*)` on every request is expensive on big tables; cache it or drop `totalItems`.

## Filtering and sorting

```text
GET /v1/products?category=electronics&price[gte]=10&price[lte]=100&status=active
GET /v1/products?sort=-createdAt,name
GET /v1/products?fields=id,name,price
```

```ts
const FILTERS = {
  category: { field: 'category', op: 'equals' },
  status: { field: 'status', op: 'equals' },
  'price[gte]': { field: 'price', op: 'gte' },
  'price[lte]': { field: 'price', op: 'lte' },
} as const

const SORTABLE = new Set(['createdAt', 'name', 'price'])
```

Every filter and sort field comes from an allowlist and is validated for type; unknown parameters are a 400, not silently ignored.
Never pass a client string into `ORDER BY` or a column name.

## Versioning and deprecation

| Strategy | Example | Trade-off |
| --- | --- | --- |
| URL path | `/v1/users` | explicit, cacheable, easy to route; the usual choice for public APIs |
| Header | `Accept: application/vnd.example.v2+json` | clean URLs, harder to try in a browser |
| Date-based header | `Api-Version: 2026-01-15` | fine-grained evolution; needs per-version transformation layers |

Bump the major version only for breaking changes: removing or renaming a field, changing a type, tightening validation, changing
error semantics. When an endpoint or version is going away:

```http
Deprecation: @1767225600
Sunset: Thu, 31 Dec 2026 23:59:59 GMT
Link: <https://api.example.com/docs/migrate-v2>; rel="deprecation"
```

`Deprecation` (RFC 9745) carries a Unix timestamp prefixed with `@`; `Sunset` (RFC 8594) carries an HTTP date. Announce the window in
the changelog and keep the old version running until the sunset date.

## Idempotency keys

Clients send `Idempotency-Key: <uuid>` on a POST that must not run twice (payments, orders). The server:

1. Scopes the key to the caller (account id plus key) and stores a fingerprint of the request body with it.
2. Claims the key atomically before doing the work (`INSERT ... ON CONFLICT DO NOTHING`, or `SET key value NX EX` in Redis). A second
   request that arrives while the first is in flight gets `409 Conflict`.
3. Stores the final status code and body with the key, and replays both for a repeat with the same body.
4. Answers `422` when the same key arrives with a different body.
5. Expires keys after a documented window (24 hours is common).

```ts
const claimed = await redis.set(`idem:${accountId}:${key}`, JSON.stringify({ state: 'pending', bodyHash }), 'EX', IDEMPOTENCY_TTL_SECONDS, 'NX')
if (claimed !== 'OK') return replayOrConflict(accountId, key, bodyHash)   // 200/201 replay, 409 in flight, 422 body mismatch
```

The header is described by an IETF HTTP API working group draft (`draft-ietf-httpapi-idempotency-key-header`); the behaviour above is
the common practice that draft and large payment APIs share.

## Rate limiting

Enforce limits on the server, per caller (user, API key or IP for anonymous traffic), with tighter limits on expensive or sensitive
routes (login, password reset, search).

```ts
// Fixed window with an atomic increment and expiry (Redis 7+ for EXPIRE ... NX)
const WINDOW_SECONDS = 60
const LIMIT = 100

const key = `rate:${callerId}:${route}`
const results = await redis.multi().incr(key).expire(key, WINDOW_SECONDS, 'NX').exec()
const count = Number(results?.[0]?.[1] ?? 0)
if (count > LIMIT) {
  res.set('Retry-After', String(await redis.ttl(key)))
  return problem(res, 429, 'https://api.example.com/problems/rate-limited', 'Too many requests')
}
```

- Fixed windows are simple but allow a burst at the window edge; a sliding window or token bucket (a small Lua script) smooths it.
- Response headers: `Retry-After` on 429 is standard. `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset` are the
  de facto convention; the IETF `RateLimit` and `RateLimit-Policy` fields are still an Internet-Draft, so pick one style and document
  it.
- Name the limits as constants and document them per plan and per route.

## Caching headers

`GET` responses carry `ETag` (or `Last-Modified`) and `Cache-Control`. Support `If-None-Match` to return `304`. Use `If-Match` with the
ETag on `PUT` and `PATCH` for optimistic concurrency, and answer `412 Precondition Failed` when it no longer matches. Details of
`Cache-Control` values are in the `performance-optimization` skill.

## Links between resources

Return the identifiers and, where useful, absolute links to related resources and available actions:

```json
{
  "id": "ord_123",
  "status": "pending",
  "links": {
    "self": "/v1/orders/ord_123",
    "cancel": "/v1/orders/ord_123/cancel",
    "customer": "/v1/customers/cus_456"
  }
}
```

Only list actions the caller can take now; omit `cancel` once the order has shipped. Full hypermedia formats (HAL, JSON:API) are a
project-wide choice; do not mix them.
