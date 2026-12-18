---
name: performance-optimization
description: "Finds and fixes measured web and backend performance problems: Core Web Vitals (LCP, INP, CLS), images and fonts, JavaScript bundle size and code splitting, HTTP and CDN caching, application caches, memory leaks in Node.js and the browser, and slow request paths. Use when a page is slow, a Lighthouse or field Web Vitals score is poor, a bundle is too big, an API endpoint is slow, a Node.js process grows in memory, or someone asks to profile or speed something up. Not for designing indexes or rewriting SQL (database-design), SEO tags (seo-meta) or game and GPU frame budgets."
metadata:
  tags: web node database
---

# Performance optimization

Measure, change one thing, measure again. A fix without a before and after number is a guess. Field data (real users at the 75th
percentile) decides Core Web Vitals; lab tools such as Lighthouse explain why.

## Targets

| Metric | Good (p75, field) | Usual cause when it fails |
| --- | --- | --- |
| LCP, Largest Contentful Paint | 2.5 s or less | late-discovered or lazy hero image, slow server response, render-blocking CSS or fonts |
| INP, Interaction to Next Paint | 200 ms or less | long main-thread tasks, heavy event handlers, large re-renders |
| CLS, Cumulative Layout Shift | 0.1 or less | images without dimensions, late-injected banners, font swaps |
| Server response (TTFB) | under 0.8 s as a rule of thumb | uncached work, N+1 queries, cold starts, redirect chains |

INP replaced FID as a Core Web Vital in March 2024.

## Fix the LCP image first

BAD: the hero is a CSS background, lazy loaded, one huge JPEG.

```html
<div class="hero" style="background-image:url(/hero-2400.jpg)" loading="lazy"></div>
```

GOOD: a real `<img>` the preload scanner finds, eager, high priority, responsive, sized.

```html
<img
  src="/hero-1200.avif"
  srcset="/hero-640.avif 640w, /hero-1200.avif 1200w, /hero-2000.avif 2000w"
  sizes="100vw"
  width="1200" height="630"
  alt="Team reviewing a dashboard"
  fetchpriority="high"
/>
```

In Next.js 16 use `next/image` with `loading="eager"` or `fetchPriority="high"` on the LCP image; the `priority` prop is deprecated in
favour of `preload`, which suits only a single known LCP image.

## Move work off the request path

BAD: the user waits for side effects.

```ts
app.post('/signup', async (req, res) => {
  const user = await createUser(req.body)
  await sendWelcomeEmail(user)   // slow third party
  await trackSignup(user)        // analytics
  res.status(201).json(user)
})
```

GOOD: respond after the write; side effects go to a durable queue with idempotent consumers.

```ts
app.post('/signup', async (req, res) => {
  const user = await createUser(req.body)
  await queue.add('welcome-email', { userId: user.id }, { jobId: `welcome:${user.id}` })
  res.status(201).json(user)
})
```

With BullMQ, a fixed `jobId` stops a retried request from adding a duplicate while the first job is still stored. A consumer can
still run a job twice (a retry after a crash), so it checks a "sent" marker before sending.

## Workflow

1. **Reproduce and measure.** Field data first (CrUX, the site's RUM), then Lighthouse or a DevTools Performance trace for the page,
   or a timing breakdown and profile for the endpoint. Write the baseline down.
2. **Find the biggest cost** in the trace: the LCP element and its delay breakdown, the long task behind a slow interaction, the span
   that dominates a request.
3. **Change one thing** from the matching reference.
4. **Measure again** under the same conditions. Keep the change only if the number moved.
5. **Guard it**: a performance budget or Lighthouse CI assertion, a bundle size check, or a latency alert, so it does not regress.

## Which reference

| Task | Read |
| --- | --- |
| LCP, INP, CLS fixes, images, fonts, third-party scripts, bundle analysis and code splitting | `references/web-vitals.md` |
| HTTP and CDN caching, Redis caching, memory leaks, connection pools, queues | `references/backend.md` |
| Running the tools: DevTools Performance and Memory, Lighthouse, Node.js CPU and heap profiles | `references/profiling-guide.md` |

Related skills: `database-design` for EXPLAIN plans, indexes and N+1 queries; `nextjs-16` for Next.js caching APIs; `docker-kubernetes`
for resource limits and autoscaling.
