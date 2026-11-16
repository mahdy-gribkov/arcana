# Cache Components and `'use cache'`

Source: the Next.js 16 docs for `use cache`, `cacheLife`, `cacheTag`, `revalidateTag`, `updateTag` and `refresh`. Check the docs bundled
in `node_modules/next/dist/docs/` for the installed version before relying on an option.

## Contents
- Turning it on
- Where the directive goes
- Lifetimes and tags
- Invalidating after a mutation
- What cannot go inside a cached scope
- Runtime caching depends on the host
- Migrating from the old model
- Troubleshooting

## Turning it on

```ts
// next.config.ts
import type { NextConfig } from 'next'

const nextConfig: NextConfig = { cacheComponents: true }
export default nextConfig
```

With Cache Components on, all dynamic code runs at request time unless a `'use cache'` scope covers it, and uncached data read outside
`<Suspense>` becomes a build error. Enabling it is not a rename of an old flag: it changes the rendering model, so turn it on as its own
change.

## Where the directive goes

A cached function or component must be `async`.

```tsx
// Function level: cache one query
export async function getProducts() {
  'use cache'
  cacheLife('hours')
  cacheTag('products')
  return db.product.findMany()
}

// Component level: cache one subtree; children pass through uncached
export async function ProductGrid({ category }: { category: string }) {
  'use cache'
  const products = await getProductsIn(category)
  return <Grid products={products} />
}
```

File level (`'use cache'` as the first line) caches every export of the file, and every export must then be async, including
`generateMetadata` and `generateStaticParams`. To prerender a whole route, put the directive in each segment file it renders: the page,
the layout and any parallel route slots.

## Lifetimes and tags

- Call `cacheLife(profile)` in every cached scope so the lifetime is visible where the data is read. Built-in profiles include
  `'seconds'`, `'minutes'`, `'hours'`, `'days'`, `'weeks'` and `'max'`. Without it the `default` profile applies (5 minutes stale on the
  client, 15 minutes revalidate on the server, no time-based expiry).
- `cacheTag(...tags)` names the entry so a mutation can invalidate it. Tag by entity (`post-${id}`) and by list (`posts`).
- A short-lived cache nested inside a cached scope without its own `cacheLife` fails the build; give the outer scope an explicit profile.
- The cache key is the build ID (or `deploymentId`), the function's identity and its serialized arguments, including values captured
  from the enclosing scope.

## Invalidating after a mutation

```ts
'use server'
import { revalidateTag, updateTag, refresh } from 'next/cache'

export async function renamePost(id: string, formData: FormData) {
  await requireEditor()                       // auth inside the action, always
  const title = parseTitle(formData)          // parse, never cast
  await db.post.update({ where: { id }, data: { title } })
  updateTag(`post-${id}`)                     // the editor sees the change on the next render
  revalidateTag('posts', 'max')               // lists refresh in the background
}

export async function markRead(id: string) {
  await requireUser()
  await db.notification.update({ where: { id }, data: { read: true } })
  refresh()                                   // re-render uncached parts, cache untouched
}
```

| Call | Semantics | Where |
| --- | --- | --- |
| `revalidateTag(tag, profile)` | stale-while-revalidate; readers may see old data briefly | Server Actions and Route Handlers |
| `updateTag(tag)` | expire and refresh in the same request (read-your-writes) | Server Actions only |
| `refresh()` | refresh the client router; no cache change | Server Actions only |

`revalidateTag('posts')` with one argument is deprecated and a type error in 16; pass a profile (`'max'` for most content).

## What cannot go inside a cached scope

- `cookies()`, `headers()`, `searchParams` or any helper that reads them, at any depth of the call stack. The error is
  `next-request-in-use-cache`; on a dynamic route it can pass `next build` and fail under `next start`. Read the value outside and pass
  it as an argument.
- Non-serializable arguments that the function reads: class instances, functions, symbols, `URL` instances. JSX `children` and Server
  Actions may pass through as long as the cached function does not inspect or call them.
- `React.cache` values set outside the scope; `'use cache'` has its own isolated `React.cache`.
- Promises that resolve to request data. Passing a `cookies()` promise into a cached component hangs the build and times out after
  about 50 seconds with "Filling a cache during prerender timed out".

`draftMode()` may be read inside a cached scope; with Draft Mode on, cached scopes re-run on every request.

## Runtime caching depends on the host

The default handler keeps entries in memory. On a long-running Node.js server they persist across requests (size them with
`cacheMaxMemorySize`); on serverless hosts they often do not survive between requests. Values computed during prerendering are reused
everywhere. When runtime reuse matters, use `'use cache: remote'` with a platform cache handler, and know that it adds a network round
trip and usually a fee. `'use cache: private'` exists for data that must vary per user and cannot be passed as an argument; prefer
passing the value. No cache entry survives a new deploy, because the build ID is part of the key.

## Migrating from the old model

| Before (15) | Now (16) |
| --- | --- |
| `experimental.ppr`, `experimental_ppr` segment export | `cacheComponents: true` (PPR in 16 works differently from the 15 canaries) |
| `experimental.dynamicIO`, `experimental.useCache` | `cacheComponents: true`, or remove the flag if you never adopted the model |
| `unstable_cacheLife`, `unstable_cacheTag` | `cacheLife`, `cacheTag` |
| `fetch(url, { cache: 'force-cache', next: { revalidate } })` everywhere | a `'use cache'` function with `cacheLife` and `cacheTag` |
| `revalidateTag('x')` | `revalidateTag('x', 'max')`, or `updateTag('x')` in a Server Action |

`unstable_cache` and the `fetch` cache still exist and are the documented way to keep data across deploys.

## Troubleshooting

- Verbose cache logs: `NEXT_PRIVATE_DEBUG_CACHE=1 npm run dev` (or `npm run start`).
- In development, logs from cached functions are prefixed with `Cache`.
- A build that hangs at prerender: look for a request-time Promise reaching a cached scope (props, closures, a shared `Map`).
- Proxy does not apply directive transforms: a cached function imported into `proxy.ts` runs uncached, and calling `cacheLife` or
  `cacheTag` there throws.
