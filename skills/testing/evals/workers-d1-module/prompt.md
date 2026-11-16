---
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---
I wrote src/server/uploadQuota.ts in my Cloudflare Worker app. It increments a row of the upload_quota D1 table per account and day, and stops writing once the daily limit is reached. Write the test for it.
