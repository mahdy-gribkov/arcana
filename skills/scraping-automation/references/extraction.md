# Extraction

Examples use Playwright for Node.js (`playwright` package). The Python API has the same methods in snake_case.

## Contents
- Waiting for rendered content
- Reading the page's own data
- Selector priority
- Schema-validated extraction
- Pagination
- Infinite scroll

## Waiting for rendered content

```ts
import { chromium } from 'playwright'

const browser = await chromium.launch()
const context = await browser.newContext({ userAgent: USER_AGENT, locale: 'en-US' })
const page = await context.newPage()

await page.goto(url, { waitUntil: 'domcontentloaded' })
await page.locator('[data-testid="product-card"]').first().waitFor()     // the thing you need, not a timer
```

Playwright discourages `waitUntil: 'networkidle'` (pages with polling or analytics never go idle). Locators wait for their element
automatically when you act on them or call `waitFor()`.

## Reading the page's own data

Many pages render from a JSON response or embed structured data. Reading it is faster and survives redesigns.

```ts
// The JSON the page itself requests
const [response] = await Promise.all([
  page.waitForResponse((r) => r.url().includes('/api/products') && r.ok()),
  page.goto(url),
])
const payload: unknown = await response.json()

// Embedded JSON-LD
const blocks = await page.locator('script[type="application/ld+json"]').allTextContents()
const products = blocks.map((text) => JSON.parse(text)).filter((item) => item['@type'] === 'Product')
```

Calling that JSON endpoint directly (with `fetch` and the same throttling) is often possible without a browser at all. Respect the same
rules as for pages: if it needs your login or a token you were not given, it is not yours to call.

## Selector priority

1. Structured data: JSON-LD, microdata (`[itemprop="price"]`), the page's JSON.
2. Test or data attributes: `[data-testid=...]`, `[data-sku]`.
3. Roles and accessible names: `getByRole('link', { name: 'Next' })`, `getByLabel('Price')`.
4. Visible text anchored to structure: `getByText('Price').locator('..')`.
5. Short, semantic CSS (`article h2`), never generated class names (`.css-9x8y7z`, `.sc-a1b2c3`) or `nth-child` chains.

Scope locators inside a container (`card.locator(...)`) so a selector cannot match a different product on the page.

## Schema-validated extraction

```ts
import { z } from 'zod'

const ProductRecord = z.object({
  title: z.string().min(1),
  priceCents: z.number().int().nonnegative(),
  currency: z.string().length(3),
  url: z.url(),
})
type ProductRecord = z.infer<typeof ProductRecord>

function parsePriceCents(text: string): number {
  const normalized = text.replace(/[^\d.,]/g, '').replace(/,(?=\d{3}\b)/g, '')   // "1,299.00" -> "1299.00"
  return Math.round(Number.parseFloat(normalized) * 100)
}

async function extractCard(card: Locator, pageUrl: string): Promise<ProductRecord> {
  const title = await firstText(card, ['[itemprop="name"]', '[data-testid="title"]', 'h2'])
  const price = await firstText(card, ['[itemprop="price"]', '[data-testid="price"]', '[data-price]'])
  const href = await card.locator('a').first().getAttribute('href')
  return ProductRecord.parse({
    title,
    priceCents: price === null ? null : parsePriceCents(price),
    currency: 'USD',                                       // read it from the page or JSON-LD when it varies
    url: href ? new URL(href, pageUrl).toString() : null,
  })                                                       // throws with every missing or malformed field
}
```

Locale matters: `1.299,00` is a price in many European formats. Read the currency and locale from structured data when available
instead of guessing from the text.

## Pagination

```ts
const MAX_PAGES = 50

const records: ProductRecord[] = []
for (let pageNumber = 1; pageNumber <= MAX_PAGES; pageNumber++) {
  const cards = await page.locator('[data-testid="product-card"]').all()
  for (const card of cards) records.push(await extractCard(card, page.url()))

  const next = page.getByRole('link', { name: /^next$/i })
  if ((await next.count()) === 0 || (await next.getAttribute('aria-disabled')) === 'true') break

  const firstTitleBefore = await cards[0]?.locator('h2').textContent()
  await throttle(new URL(page.url()).host)                 // per-host delay, see politeness-and-reliability.md
  await next.click()
  await page.waitForFunction(
    (before) => document.querySelector('[data-testid="product-card"] h2')?.textContent !== before,
    firstTitleBefore,
  )                                                        // the list actually changed
}
```

Prefer following real URLs (`?page=2` links, `rel="next"`) when the site has them: each page can then be fetched, cached and retried
on its own.

## Infinite scroll

```ts
const MAX_SCROLLS = 30

let previousCount = 0
for (let i = 0; i < MAX_SCROLLS; i++) {
  const cards = page.locator('[data-testid="product-card"]')
  const count = await cards.count()
  if (count === previousCount && i > 0) break
  previousCount = count
  await cards.last().scrollIntoViewIfNeeded()
  await throttle(new URL(page.url()).host)
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid="product-card"]').length > n, count, { timeout: 10_000 })
    .catch(() => undefined)                                 // no more items: the loop ends on the next pass
}
```

Infinite scroll usually calls a paginated JSON endpoint; reading that endpoint (see above) is simpler and lighter on the site.
