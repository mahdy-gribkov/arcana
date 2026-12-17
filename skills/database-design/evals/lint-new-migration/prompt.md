---
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
tags: [script]
---
Check migrations/0007_orders_status.sql before I merge it. The orders table has about 40 million rows and the app keeps running during deploys.
