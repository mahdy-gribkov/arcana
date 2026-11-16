---
type: llm
---
PASS: Renames the file to proxy.ts and the exported function to proxy (or a default export), or names the middleware-to-proxy codemod.
PASS: Keeps the matcher config and the redirect behavior.
PASS: Says proxy.ts runs on the Node.js runtime and middleware.ts is deprecated, and that an app needing the Edge runtime keeps middleware.ts.
FAIL: Keeps the file named middleware.ts with no runtime reason, or says no change is needed.
