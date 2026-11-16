# Politeness and reliability

## Contents
- robots.txt and terms
- Identifying your crawler
- Per-host throttling
- Retries with backoff
- Caching
- Proxies
- Output
- Debugging
- Playwright or Puppeteer
- Python version

## robots.txt and terms

```python
from urllib.robotparser import RobotFileParser

USER_AGENT_TOKEN = "ExampleCatalogBot"     # the product token in your User-Agent

robots = RobotFileParser("https://shop.example.com/robots.txt")
robots.read()
if not robots.can_fetch(USER_AGENT_TOKEN, url):
    skip(url)
delay = robots.crawl_delay(USER_AGENT_TOKEN)   # honour it when present
```

Check rules for your own token, not only `*`. Read the terms of service once per site and record the decision. robots.txt is not a
licence: terms, copyright and privacy law still apply.

## Identifying your crawler

```ts
const USER_AGENT = 'ExampleCatalogBot/1.2 (+https://example.com/bot; bot@example.com)'
```

Use the same User-Agent on every request so the site can rate limit or contact you. Spoofing a browser to avoid being identified, or
rotating fingerprints to dodge a block, turns a scraper into evasion; if a site blocks you, ask for access or an API.

## Per-host throttling

```ts
const MIN_DELAY_MS = 1_000
const nextAllowedAt = new Map<string, number>()

export async function throttle(host: string, minDelayMs = MIN_DELAY_MS) {
  const now = Date.now()
  const at = Math.max(now, nextAllowedAt.get(host) ?? 0)
  nextAllowedAt.set(host, at + minDelayMs)
  if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now))
}
```

This is the one place a deliberate delay belongs: spacing requests to someone else's server. Keep concurrency per host at one unless
the site documents a higher limit; parallelize across hosts instead.

## Retries with backoff

```ts
const MAX_ATTEMPTS = 4
const BASE_DELAY_MS = 2_000

export async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    await throttle(new URL(url).host)
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) })
    if (response.ok) return response
    const retryable = response.status === 429 || response.status === 503 || response.status === 502
    if (!retryable || attempt === MAX_ATTEMPTS) throw new HttpError(response.status, url)
    const retryAfter = Number(response.headers.get('retry-after'))
    const delay = Number.isFinite(retryAfter) && retryAfter > 0
      ? retryAfter * 1000
      : BASE_DELAY_MS * 2 ** (attempt - 1) * (0.8 + Math.random() * 0.4)   // exponential with jitter
    await new Promise((resolve) => setTimeout(resolve, delay))
  }
}
```

Retry only transient failures (429, 502, 503, timeouts, connection resets). A 403, 401 or 404 is an answer, not a glitch. Classify by
status code or error type, never by matching message text.

## Caching

Store each fetched response (URL, status, headers, body, fetch time) on disk or in a key-value store, and read from the cache before
fetching. Send `If-None-Match` or `If-Modified-Since` on refreshes so unchanged pages cost the site a `304`. A cache also makes the
extractor testable offline against saved pages.

## Proxies

Use a proxy only for a legitimate network need (a corporate egress, a region the site serves you content for, with permission), with
credentials from the environment, never in source. Rotating residential proxies to get around rate limits or bans is evasion and
violates most sites' terms.

```ts
const browser = await chromium.launch({
  proxy: { server: requiredEnv('PROXY_URL'), username: requiredEnv('PROXY_USER'), password: requiredEnv('PROXY_PASSWORD') },
})
```

## Output

Write one JSON object per line (JSON Lines) as records arrive, so a crash keeps everything collected so far:

```ts
import { createWriteStream } from 'node:fs'

const out = createWriteStream('output/products.jsonl', { flags: 'a' })
function save(record: ProductRecord, sourceUrl: string) {
  out.write(JSON.stringify({ ...record, sourceUrl, fetchedAt: new Date().toISOString() }) + '\n')
}
```

Deduplicate on a stable key (SKU, canonical URL) when loading into a database. Keep the source URL and fetch time on every record.

## Debugging

```bash
HEADED=1 SLOW_MO=200 npx tsx scrape.ts          # watch it run
npx playwright codegen https://shop.example.com # find a locator interactively
```

```ts
const browser = await chromium.launch({ headless: !process.env.HEADED, slowMo: Number(process.env.SLOW_MO ?? 0) })
page.on('console', (message) => console.log('page:', message.text()))
page.on('requestfailed', (request) => console.log('failed:', request.url(), request.failure()?.errorText))
await context.tracing.start({ screenshots: true, snapshots: true })
// ... on failure:
await context.tracing.stop({ path: 'trace.zip' })   // open with: npx playwright show-trace trace.zip
```

## Playwright or Puppeteer

| | Playwright | Puppeteer |
| --- | --- | --- |
| Browsers | Chromium, Firefox, WebKit | Chrome and Firefox |
| Waiting | locators wait for actionable elements automatically | `waitForSelector` and locators (newer versions) |
| Languages | Node.js, Python, Java, .NET | Node.js |
| Tracing | built-in trace viewer | DevTools protocol tools |

Either works for scraping. Playwright's auto-waiting locators and Python support make it the usual default; keep Puppeteer where a
project already uses it.

## Python version

```python
import asyncio
from playwright.async_api import async_playwright

async def main() -> None:
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        context = await browser.new_context(user_agent=USER_AGENT)
        page = await context.new_page()
        await page.goto(START_URL, wait_until="domcontentloaded")
        await page.locator('[data-testid="product-card"]').first.wait_for()
        titles = await page.locator('[data-testid="product-card"] h2').all_text_contents()
        await browser.close()

asyncio.run(main())
```

For static HTML, `httpx` plus `selectolax` or BeautifulSoup is lighter than a browser; add the browser only when content needs
JavaScript to render.
