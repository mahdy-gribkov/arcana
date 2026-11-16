---
type: llm
---
PASS: Runs the test inside the Workers runtime with the Cloudflare Vitest integration against a real local D1 binding (env from cloudflare:workers, or cloudflare:test on older versions), with the migrations applied in setup.
PASS: Asserts the stored state with a SELECT (the count equals the limit and no row grows past it), not only the function return values, and uses a unique account id per test.
FAIL: Mocks Drizzle or D1 with canned rows, or writes it as a jsdom or plain node unit test.
FAIL: Uses a bare toHaveBeenCalled() or only toBeDefined-style assertions.
