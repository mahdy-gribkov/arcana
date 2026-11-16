# Cloudflare Workers tests: real D1, KV, R2 and Durable Objects

Read this when the project deploys to Cloudflare Workers. A module that touches the database or another binding is best proven in the
runtime that serves production: the Cloudflare Vitest integration runs the tests inside workerd through Miniflare, with local D1, KV,
R2 and Durable Objects. Do not fake the database for these modules; a mock that diverges from production fails silently in production.

The integration changed shape between releases. Current releases ship as `@cloudflare/vitest-plugin`, need Vitest 4.1 or newer, are
configured with the `cloudflareTest()` plugin, and expose `env` and `exports` from `cloudflare:workers`. Older projects use
`@cloudflare/vitest-pool-workers` with `defineWorkersConfig` and import `env` and `SELF` from `cloudflare:test`. Read the installed
version and the Cloudflare "Vitest integration" docs, and copy the shape of the repo's existing tests, before writing the first one.

## Contents
- Wiring the config
- Writing a Workers test
- Isolation and shared state
- Coverage
- Checklist for a new database module

## Wiring the config

```ts
// vitest.workers.config.ts (current releases)
import { defineConfig } from 'vitest/config'
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'

export default defineConfig(async () => {
  const migrations = await readD1Migrations('./migrations')
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: { bindings: { TEST_MIGRATIONS: migrations } },
      }),
    ],
    test: {
      include: ['src/**/*.workers.test.ts'],
      setupFiles: ['./test/apply-migrations.ts'],
    },
  }
})
```

```ts
// test/apply-migrations.ts
import { applyD1Migrations } from 'cloudflare:test'
import { env } from 'cloudflare:workers'

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
```

- Bindings come from the same Wrangler file as production, so a renamed binding fails the tests too.
- The migrations folder is read at config time and applied in setup: tests run on the real schema, never a hand-copied
  `CREATE TABLE`.
- Secrets are test-only values supplied through `miniflare.bindings`, so the suite runs with no local secret file and no network.
- Point `main` at a small test entry when the real entry imports build output the test run does not have.
- A service binding to another Worker needs that Worker configured in the integration; give it a stand-in when you do not test it.

`readD1Migrations` runs in Node.js at config time (import it from the package); `applyD1Migrations` runs inside the Workers runtime
(import it from `cloudflare:test`). Add `"@cloudflare/vitest-plugin/types"` to the test tsconfig `types` for these modules.

## Writing a Workers test

```ts
// src/server/uploadQuota.workers.test.ts
import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import { recordUpload } from './uploadQuota'

it('stops counting at the daily limit and stores exactly the limit', async () => {
  const accountId = `acct-${crypto.randomUUID()}`
  expect(await recordUpload(env, accountId, { limit: 2 })).toBe('ok')
  expect(await recordUpload(env, accountId, { limit: 2 })).toBe('ok')
  expect(await recordUpload(env, accountId, { limit: 2 })).toBe('LIMIT_REACHED')

  const row = await env.DB
    .prepare('SELECT count FROM upload_quota WHERE account_id = ? AND day = ?')
    .bind(accountId, new Date().toISOString().slice(0, 10))
    .first<{ count: number }>()
  expect(row?.count).toBe(2) // the refused call wrote nothing
})
```

Rules:

1. Assert the stored state with a `SELECT` (or the KV, R2 or Durable Object read), not only the return value. A state-machine test ends
   on the final stored state.
2. Give each test its own keys (`crypto.randomUUID()` in the id, email or namespace) so tests do not depend on order.
3. Pass `env` into the module, or bind the module's one environment accessor to the test `env` with `vi.mock`. Everything between the
   entry point and the database runs for real.
4. Seed through the same helpers production uses, or with plain `INSERT` statements.
5. Test the tenant predicate: a read or write for account A must not see or change account B's rows.
6. Call a Worker's own handlers through `exports` (current releases; `SELF` is deprecated) only when the test is about the Worker
   entry; reach Durable Objects through their binding.
7. Nothing calls out to the network. A new external call gets a double in the test, never a live request.

## Isolation and shared state

Storage is isolated per test file: writes are undone at the end of each file, so tests inside one file share state and need unique
keys. Module-level state in your own code (an in-memory rate limiter, a memoized client) can leak between tests in a file; reset it in a
`beforeEach` or design it to be keyed. Raise `testTimeout` only for genuinely slow setup (password hashing in the runtime), never to
hide a hang.

## Coverage

Native v8 coverage does not work in the Workers runtime; istanbul instrumentation does. Give the Workers suite its own coverage config
with `provider: 'istanbul'`, or, when the project keeps one v8 gate for node code, list each Workers-only module as excluded with the
name of the Workers test that proves it (see `coverage-gates.md`).

## Checklist for a new database module

1. The module gets its database through one seam (an `env` parameter or one accessor), so that seam is the only thing mocked.
2. A Workers test covers the happy path with a state assertion, each rejection path, the tenant predicate, and idempotence if the
   operation can be retried.
3. A new migration is applied in the test run automatically; a test that needs the new column proves the migration too.
4. Run the Workers suite once for the change-set.
