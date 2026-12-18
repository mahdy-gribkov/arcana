---
name: nextjs-16
description: "Builds, reviews and upgrades Next.js 16 App Router code: async params and request APIs, Server and Client Components, Server Actions, Cache Components with \"use cache\", revalidateTag, updateTag and refresh, proxy.ts (the renamed middleware.ts), streaming with Suspense, error and loading files, parallel routes and Turbopack config. Use when writing or migrating code in an app/ directory, editing next.config, page.tsx, layout.tsx, route.ts, error.tsx or proxy.ts, upgrading from Next.js 15, or asking how caching, server components or server actions work in Next.js 16. Not for SEO metadata (seo-meta), Core Web Vitals tuning (performance-optimization), translations (i18n-localization) or non-Next.js servers such as Express."
metadata:
  tags: react nextjs typescript web
  companions: tailwind-css
---

# Next.js 16

Scope: the App Router in Next.js 16. Read `package.json` first. If `next` is 15 or older, say so and use that version's rules; the
upgrade steps are in `references/upgrade-16.md`. The Next.js docs ship inside the package (`node_modules/next/dist/docs/`); when a rule
here and the installed docs disagree, the installed docs win.

## Rules that hold everywhere

1. **Server Components by default.** Add `'use client'` only for state, effects, event handlers or browser APIs, and push it to the
   smallest leaf.
2. **Request APIs are async.** `params`, `searchParams`, `cookies()`, `headers()` and `draftMode()` return Promises. Await them, or use
   React `use()` in a Client Component. Run `npx next typegen` for the `PageProps`, `LayoutProps` and `RouteContext` helpers.
3. **Caching is opt-in.** With `cacheComponents: true`, nothing is cached unless it is inside `'use cache'`. Give every cached scope an
   explicit `cacheLife` and a `cacheTag` you can invalidate.
4. **Mutations go through Server Actions**, and every action checks authentication and authorization itself. Proxy is not an auth
   boundary on its own: a matcher change can silently drop coverage of an action.
5. **Every parallel route slot has a `default.tsx`**, or the build fails.

## Proxy replaces middleware

`middleware.ts` is deprecated and renamed to `proxy.ts`. Proxy runs on the Node.js runtime, and the runtime cannot be configured.

BAD: renaming blindly, or keeping a deprecated file without a reason.

```ts
// middleware.ts, kept only out of habit
export function middleware(request: NextRequest) { /* ... */ }
```

GOOD: the same logic in `proxy.ts`, with a matcher that limits where it runs.

```ts
// proxy.ts (project root, or src/ next to app/)
import { NextResponse, type NextRequest } from 'next/server'

export function proxy(request: NextRequest) {
  if (!request.cookies.has('session')) {
    return NextResponse.redirect(new URL('/login', request.url))
  }
  return NextResponse.next()
}

export const config = {
  matcher: ['/account/:path*'],
}
```

Run `npx @next/codemod@canary middleware-to-proxy .` to rename the file and the function. Config flags with `middleware` in the name
are renamed too (`skipMiddlewareUrlNormalize` is now `skipProxyUrlNormalize`).

**The exception: keep `middleware.ts` when the code needs the Edge runtime.** The upgrade guide says so directly: the edge runtime is
not supported in `proxy`, so an app that depends on Edge middleware keeps `middleware.ts` until Next.js documents an Edge path. The
same applies when the hosting adapter does not support a Node.js proxy yet: check the adapter's support table (for example OpenNext
for Cloudflare) before renaming. Say which case applies in the review.

## Caching in one screen

```ts
// next.config.ts
const nextConfig = { cacheComponents: true }
export default nextConfig

// lib/posts.ts
import { cacheLife, cacheTag } from 'next/cache'

export async function getPost(slug: string) {
  'use cache'
  cacheLife('hours')
  cacheTag(`post-${slug}`)
  return db.post.findUnique({ where: { slug } })
}
```

- `revalidateTag(tag, 'max')` marks data stale and serves stale while it refreshes. The one-argument form is deprecated.
- `updateTag(tag)` expires and re-reads in the same request (read-your-writes). Server Actions only.
- `refresh()` refreshes the client router from a Server Action without touching the cache.
- Never read `cookies()`, `headers()` or `searchParams` inside a `'use cache'` scope. Read them outside and pass the values in.

Full rules, serialization limits and build-hang causes are in `references/caching.md`.

## Workflow

1. **Check the version** in `package.json` and whether `cacheComponents` is on in `next.config`.
2. **Find the nearest sibling route** and copy its structure: guards, data access, error and loading files.
3. **Write the Server Component first**, await the request APIs, and wrap slow parts in `<Suspense>`.
4. **Add mutations as Server Actions** with the auth check inside, then `updateTag` or `revalidateTag` for the data they change.
5. **Add `error.tsx`, `loading.tsx` and `not-found.tsx`** where the segment needs them; `error.tsx` uses the `retry` prop.
6. **Run the gates**: type check, lint (Next.js 16 has no `next lint`; run ESLint or Biome directly), `next build`, and the tests.

## Which reference

| Task | Read |
| --- | --- |
| `'use cache'`, `cacheLife`, `cacheTag`, invalidation, runtime caching per host | `references/caching.md` |
| Routes, layouts, async params, streaming, Server Actions, error files, parallel routes, route handlers | `references/routing-and-rendering.md` |
| Upgrading from 15: codemods, breaking changes, Turbopack, `next/image` defaults, removed APIs | `references/upgrade-16.md` |

Related skills: `seo-meta` for metadata, sitemaps and OG images; `performance-optimization` for Core Web Vitals and bundle size;
`i18n-localization` for next-intl routing; `ts-dev` for a TypeScript review; `testing` for tests.
