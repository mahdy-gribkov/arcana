# Upgrading to Next.js 16

Source: the official "How to upgrade to version 16" guide and the API reference pages it links. Read the guide bundled with the
installed version (`node_modules/next/dist/docs/`) before starting; later 16.x minors remove more experimental flags.

## Contents
- Order of work
- Requirements
- Proxy instead of middleware
- Async request APIs
- Turbopack
- Caching API changes
- next/image defaults
- Removed features
- Review checklist

## Order of work

1. Upgrade on a clean branch: `npx @next/codemod@canary upgrade latest` (pnpm: `pnpm dlx`). It updates the Turbopack config, moves
   `next lint` to the ESLint CLI, renames `middleware` to `proxy`, drops `unstable_` prefixes and removes `experimental_ppr` exports.
2. The upgrade codemod does not finish the async request API migration. If code still reads `params`, `searchParams`, `cookies()`,
   `headers()` or `draftMode()` synchronously, run `npx @next/codemod@canary next-async-request-api .` and resolve every comment and
   `UnsafeUnwrapped` cast it leaves.
3. Upgrade `react`, `react-dom`, `@types/react` and `@types/react-dom` with Next.js.
4. Work through the sections below, then build, run the tests and exercise the changed runtime paths. A green build alone does not
   prove runtime behaviour.

## Requirements

| Requirement | Minimum |
| --- | --- |
| Node.js | 20.9 (Node.js 18 is no longer supported) |
| TypeScript | 5.1 |
| Browsers | Chrome 111, Edge 111, Firefox 111, Safari 16.4 |

## Proxy instead of middleware

- Rename `middleware.ts` to `proxy.ts` and the exported function to `proxy` (a default export also works; the guide recommends the
  name `proxy` either way). `npx @next/codemod@canary middleware-to-proxy .` does both.
- Proxy runs on Node.js and setting `runtime` in it throws. **Edge middleware is not renamed blindly**: an app that needs the Edge
  runtime keeps `middleware.ts`, which still works while deprecated. Check the deployment adapter too; a host or adapter without
  Node.js proxy support keeps `middleware.ts` until it adds it.
- Renamed config flags: `skipMiddlewareUrlNormalize` is `skipProxyUrlNormalize`.
- Proxy runs on every route its matcher covers, including `_next/static` and images when there is no matcher. Server Functions are
  POSTs to the page route that uses them, so a narrower matcher can drop them from proxy coverage. Keep auth checks inside each Server
  Function.

## Async request APIs

Synchronous access is removed in 16. These are Promises: `cookies()`, `headers()`, `draftMode()`, `params` in `layout`, `page`,
`route`, `default`, `opengraph-image`, `twitter-image`, `icon` and `apple-icon`, and `searchParams` in `page`. The `id` passed to an
image function from `generateImageMetadata` and to `sitemap` from `generateSitemaps` is a Promise too. `npx next typegen` generates the
`PageProps`, `LayoutProps` and `RouteContext` helpers.

## Turbopack

- Turbopack is the default for `next dev` and `next build`; drop `--turbopack` from scripts.
- A custom `webpack` config (often added by a plugin) fails `next build`. Migrate it to `turbopack` options, or build with
  `next build --webpack`.
- `experimental.turbopack` moved to the top-level `turbopack` key.
- Turbopack does not support the Sass `~` import prefix; import `bootstrap/...` directly or alias `'~*': '*'` in
  `turbopack.resolveAlias`.
- File-system caching for `next dev` and `next build` is on by default in current 16.x releases; the
  `experimental.turbopackFileSystemCacheForDev` and `...ForBuild` options configure or disable it.
- `next dev` writes to `.next/dev`, so `dev` and `build` can run at the same time; a lockfile stops two `dev` servers on one project.
- `reactCompiler: true` is a stable top-level option, off by default, and needs `babel-plugin-react-compiler`. It slows compiles; do not
  turn it on just to finish the upgrade.

## Caching API changes

- `revalidateTag(tag)` needs a second argument, a `cacheLife` profile: `revalidateTag('posts', 'max')`.
- New `updateTag(tag)` (read-your-writes) and `refresh()`, both Server Actions only.
- `cacheLife` and `cacheTag` are stable; drop the `unstable_` aliases.
- `experimental.ppr`, `experimental.dynamicIO` and `experimental.useCache` are gone. Use `cacheComponents: true` only if you adopt the
  Cache Components model (see `caching.md`); otherwise delete the flags.

## next/image defaults

| Change | Restore the old behaviour |
| --- | --- |
| `priority` is deprecated in favour of `preload` | for the LCP image prefer `loading="eager"` or `fetchPriority="high"`; use `preload` only for a single known LCP image |
| `minimumCacheTTL` default is 4 hours (was 60 s) | `images.minimumCacheTTL: 60` |
| `imageSizes` no longer contains 16 | list it in `images.imageSizes` |
| `qualities` default is `[75]`; other `quality` values are coerced | list the values in `images.qualities` |
| Local sources with a query string need `images.localPatterns[].search` | add the pattern |
| Optimizing a local IP is blocked | `images.dangerouslyAllowLocalIP: true`, private networks only |
| `maximumRedirects` default is 3 | set it explicitly |
| `images.domains` and `next/legacy/image` are deprecated | `images.remotePatterns` and `next/image` |

## Removed features

- AMP (`next/amp`, `useAmp`, the `amp` config).
- `next lint` and the `eslint` key in `next.config`; `next build` no longer lints. `@next/eslint-plugin-next` defaults to flat config.
- `serverRuntimeConfig` and `publicRuntimeConfig`: read `process.env` on the server, use `NEXT_PUBLIC_` for client values, and call
  `await connection()` before reading an env var that must be read at request time.
- `devIndicators` options `appIsrStatus`, `buildActivity` and `buildActivityPosition`.
- `unstable_rootParams`: use `next/root-params`.
- Experimental flags removed in later minors, for example `experimental.viewTransition` (16.3) and `experimental.appNewScrollHandler`
  (16.4). Remove them when you reach those versions.
- Next.js no longer overrides `scroll-behavior: smooth` during navigation; add `data-scroll-behavior="smooth"` on `<html>` to restore it.
- `next build` output no longer prints `size` and `First Load JS`; measure with Lighthouse or field data instead.

## Review checklist

- [ ] Node.js, TypeScript and React meet the minimums.
- [ ] Scripts and CI match the bundler in use, including plugins, loaders, aliases and Sass imports.
- [ ] Middleware and proxy keep the runtime and routing they need; Edge middleware was not renamed blindly.
- [ ] Image requests work under the new defaults and keep the intended quality.
- [ ] Cache API calls use the new signatures; React Compiler and Cache Components were not switched on just to finish the upgrade.
- [ ] Removed APIs and config keys have no remaining users; `next lint` is gone from scripts and CI.
- [ ] Async request API callers are migrated, including image and sitemap functions.
- [ ] Every parallel route slot has a `default.tsx`, and direct navigation and reloads show the intended fallback.
