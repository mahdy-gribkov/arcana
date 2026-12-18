---
name: scraping-automation
description: "Builds and fixes respectful web scrapers and browser automation with Playwright (and Puppeteer): checking for an API or feed first, robots.txt and terms, per-host rate limits and backoff, waiting on rendered content, resilient selectors with fallbacks, schema-validated extraction, pagination and infinite scroll, retries, caching and structured output. Use when writing or debugging a scraper, crawler or browser automation script, extracting data from pages that render with JavaScript, selectors break after a redesign, requests get 403 or 429 responses, or someone mentions Playwright, Puppeteer, scraping or crawling. Not for end-to-end tests of your own app (testing), cleaning data after it is collected, or bypassing logins, paywalls, CAPTCHAs or bot protection."
metadata:
  tags: scraping automation typescript python
---

# Scraping and browser automation

Collect only what you may collect, as gently as the site needs, and fail loudly when the page changes. Before writing code, look for
an official API, a JSON endpoint the page itself calls, a feed or sitemap, or a data export; any of them beats parsing HTML.

## Rules

1. **Permission first**: read `robots.txt` and the site's terms, skip disallowed paths, and stop if the terms forbid automated access.
   Personal data needs a lawful basis under the privacy law that applies to you.
2. **Identify yourself**: a stable, honest User-Agent with a contact URL or email. Do not rotate fake browser fingerprints or proxies to
   get around blocks.
3. **Throttle per host**: one request at a time per host with a delay (a second or more), and back off on 429 and 503, honouring
   `Retry-After`. A 403 means stop and ask for access, not retry harder.
4. **Never bypass access controls**: no login sharing, paywall circumvention, CAPTCHA solving or bot-protection evasion.
5. **Wait for the content, not the clock**: wait for the element or response you need; no fixed sleeps and no `networkidle`.
6. **Validate every record** against a schema and fail on missing required fields, so a redesign is noticed the day it ships.
7. **Cache responses** so reruns and retries do not hit the site again.

## Resilient selectors

BAD: generated class names and positional paths that change with every deploy.

```ts
const price = await page.locator('#root > div:nth-child(3) > div > p.css-9x8y7z').textContent()
```

GOOD: stable hooks first (structured data, data attributes, roles and labels), with a fallback chain and a loud failure.

```ts
import type { Locator, Page } from 'playwright'

async function firstText(scope: Page | Locator, selectors: readonly string[]): Promise<string | null> {
  for (const selector of selectors) {
    const match = scope.locator(selector).first()
    if (await match.count()) return (await match.textContent())?.trim() ?? null
  }
  return null
}

const PRICE_SELECTORS = ['[itemprop="price"]', '[data-testid="price"]', '[data-price]'] as const
const price = await firstText(card, PRICE_SELECTORS)
if (price === null) throw new LayoutChangedError('price', page.url())
```

Check for JSON-LD first: `page.locator('script[type="application/ld+json"]')` often holds the product, price and availability in a
stable, documented format.

## Workflow

1. **Look for data before markup**: open DevTools, Network tab, and watch for the JSON requests the page makes; check for an API,
   a sitemap and JSON-LD.
2. **Check permission**: robots.txt for your user agent, the terms, and whether personal data is involved.
3. **Write the extractor** for one page with a schema (`references/extraction.md`), and run it headed while developing.
4. **Add crawling**: pagination, per-host throttling, retries with backoff, a response cache and a page limit
   (`references/politeness-and-reliability.md`).
5. **Store structured output** (JSON Lines or a database) with the source URL and fetch time on every record.
6. **Monitor**: count records per run and alert when it drops or when required fields go missing.

## Which reference

| Task | Read |
| --- | --- |
| Waiting for rendered content, selectors, JSON-LD and API interception, schema extraction, pagination and infinite scroll | `references/extraction.md` |
| robots.txt, throttling, retries, caching, output, debugging, Playwright or Puppeteer, Python Playwright | `references/politeness-and-reliability.md` |
