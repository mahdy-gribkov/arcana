# Core Web Vitals and front-end weight

## Contents
- LCP
- INP
- CLS
- Images
- Fonts
- Third-party scripts
- Bundle analysis
- Code splitting and tree shaking

## LCP

Break LCP into its four parts in the DevTools Performance panel (TTFB, resource load delay, resource load duration, element render
delay) and fix the largest one.

1. **Discovery**: the LCP image is an `<img>` in the initial HTML, not a CSS background or a client-rendered element.
2. **Priority**: `fetchpriority="high"` on the LCP image and no `loading="lazy"` on anything above the fold. Preload only when the image
   cannot be in the HTML (`<link rel="preload" as="image" imagesrcset=... imagesizes=...>`).
3. **Size**: responsive `srcset` and `sizes`, AVIF or WebP, dimensions that match the rendered size.
4. **Server**: cache the HTML at the edge where possible, remove redirect chains, and use `103 Early Hints` when the host supports it.
5. **Render blocking**: inline the critical CSS for the first screen (for example with `beasties`, the maintained fork of `critters`)
   and load the rest normally; do not block on web fonts (see Fonts).

## INP

INP measures the delay from an interaction to the next frame, across the whole visit. Find the slow interaction in field data or with
the DevTools "Interactions" track, then:

1. Break long tasks (over 50 ms). Yield to the main thread between chunks:

```ts
async function processInChunks<T>(items: T[], handle: (item: T) => void) {
  for (let index = 0; index < items.length; index++) {
    handle(items[index]!)
    if (index % 50 === 49) {
      if ('scheduler' in globalThis && 'yield' in globalThis.scheduler) await globalThis.scheduler.yield()
      else await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }
}
```

2. Give visual feedback first, then do the work: update the pressed state, then `await` a yield, then run the expensive part.
3. Move pure computation to a Web Worker.
4. In React, keep state local to the component that changes, mark non-urgent updates with `startTransition`, and virtualize long lists.
5. Avoid layout thrashing: read layout values in one batch, then write styles in one batch.
6. Use `content-visibility: auto` with `contain-intrinsic-size` on long offscreen sections.

## CLS

1. Every image and video has `width` and `height` (or CSS `aspect-ratio`), so space is reserved before it loads.
2. Reserve space for ads, embeds and late banners with `min-height`; never insert content above what the user is reading unless they
   asked for it.
3. Animate with `transform` and `opacity`, not `top`, `left`, `width` or `height`.
4. Match the fallback font's metrics to the web font (`size-adjust`, `ascent-override`; `next/font` does this automatically).

## Images

| Format | Use for |
| --- | --- |
| AVIF | photos and complex images; usually the smallest |
| WebP | photos where AVIF encoding is too slow or unsupported in the pipeline |
| SVG | icons, logos, simple illustrations |
| PNG | screenshots with sharp text, or when lossless transparency is needed |

```ts
import sharp from 'sharp'

await sharp(input)
  .resize(1200, 630, { fit: 'cover', position: 'attention' })
  .avif({ quality: 50 })
  .toFile('hero-1200.avif')
```

Compare quality settings by eye on the real images; there is no universal equivalence between AVIF and JPEG quality numbers.

## Fonts

- Self-host fonts and subset them to the scripts you use; `next/font` does both for Next.js.
- `font-display: swap` shows text immediately (with a possible shift); `optional` avoids the shift but may skip the web font on slow
  connections. Pair either with metric overrides.
- Preload only the one or two fonts used above the fold.

## Third-party scripts

Load analytics and widgets after the page is interactive (`<script async>`, `defer`, or `next/script` with `strategy="afterInteractive"`
or `"lazyOnload"`). Each tag needs an owner and a reason; remove the ones nobody reads. A consent banner that blocks rendering is an LCP
problem too.

## Bundle analysis

```bash
npx next analyze                    # Next.js 16.1+ with Turbopack; --output writes .next/diagnostics/analyze
ANALYZE=true npm run build          # Next.js with webpack and @next/bundle-analyzer configured
npx vite-bundle-visualizer          # Vite
npx source-map-explorer 'dist/**/*.js'   # any bundler that emits source maps
```

Look for duplicate copies of a dependency, whole libraries imported for one function, date libraries with every locale, polyfills for
browsers you do not support, and code that only runs on the server shipped to the client.

## Code splitting and tree shaking

```tsx
import { lazy, Suspense } from 'react'

const ChartPanel = lazy(() => import('./ChartPanel'))   // loaded when first rendered

export function Report() {
  return (
    <Suspense fallback={<ChartSkeleton />}>
      <ChartPanel />
    </Suspense>
  )
}
```

- Split by route first, then by heavy components that are not visible at first paint (charts, editors, maps).
- Prefetch on intent (hover, focus, viewport) for the next likely route.
- Tree shaking needs ES modules. Mark side-effect-free packages with `"sideEffects": false` (or list the files that have side effects).
- Barrel files that re-export a whole folder slow builds and can pull in more than you import; import from the module that defines the
  symbol, or use `optimizePackageImports` in Next.js for large libraries.
- In React Server Component apps, keep heavy rendering-only libraries (syntax highlighting, markdown) on the server so they never ship.
