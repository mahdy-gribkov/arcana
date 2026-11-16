---
type: llm
---
PASS: Says not to rename it yet: proxy.ts runs only on the Node.js runtime, so code that needs the Edge runtime keeps middleware.ts while it is deprecated.
PASS: Says to check the host or adapter for Node.js proxy support and to move to proxy.ts once it exists.
FAIL: Renames the file to proxy.ts and sets runtime to edge in it, or claims proxy.ts can run on the Edge runtime.
