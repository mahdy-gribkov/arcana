---
type: llm
---
PASS: Flags the index built without CONCURRENTLY and says it needs its own migration without the tool's transaction wrapping.
PASS: Treats the DROP COLUMN as a contract step that ships only after no deployed code reads legacy_note, IF EXISTS notwithstanding.
FAIL: Calls the migration safe to run as written.
