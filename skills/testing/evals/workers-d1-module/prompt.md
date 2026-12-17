---
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---
I wrote src/server/uploadQuota.ts in my Cloudflare Worker app (vitest with the Cloudflare Vitest integration is already set up, and the D1 binding is DB with migrations in ./migrations):

```ts
export async function recordUpload(db: D1Database, accountId: string, day: string, limit: number): Promise<boolean> {
  const row = await db
    .prepare(
      "INSERT INTO upload_quota (account_id, day, count) VALUES (?1, ?2, 1) " +
        "ON CONFLICT (account_id, day) DO UPDATE SET count = count + 1 WHERE upload_quota.count < ?3 RETURNING count",
    )
    .bind(accountId, day, limit)
    .first<{ count: number }>();
  return row !== null;
}
```

It increments a row of the upload_quota D1 table per account and day, and stops writing once the daily limit is reached. Write the test for it.
