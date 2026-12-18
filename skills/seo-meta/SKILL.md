---
name: seo-meta
description: "Adds and reviews SEO metadata in Next.js App Router apps: the Metadata API (metadata, generateMetadata, title templates, metadataBase), canonical URLs, Open Graph and Twitter cards, opengraph-image files, JSON-LD structured data, sitemap.ts, robots.ts and hreflang alternates. Use when adding or fixing page titles, descriptions, canonical tags, social cards, schema.org markup, a sitemap or robots file, or when someone mentions SEO, meta tags, rich results or link previews. Not for page speed or Core Web Vitals (performance-optimization), translating content (i18n-localization) or general Next.js routing (nextjs-16)."
metadata:
  tags: web seo nextjs
  companions: nextjs-16
---

# SEO metadata for Next.js

Scope: what search engines and link previews read from a Next.js App Router app. Speed is part of ranking but lives in the
`performance-optimization` skill. Check the Next.js version first: from Next.js 15, `params` and `searchParams` are Promises.

## Rules

1. **Metadata comes from the Metadata API**, never from hand-written `<head>` or `<meta>` tags in components.
2. **Set `metadataBase` once** in the root layout so relative canonical and image URLs resolve to absolute ones.
3. **Every indexable page has a self-referencing canonical**, including page 2 and later of a list. Duplicates (print views, tracking
   parameters) point to the original and carry `robots: { index: false }` when they should not rank.
4. **Titles use a template** from the root layout (`'%s | Site'`); each page sets only its own part.
5. **JSON-LD matches visible content** and is escaped before it goes into a `<script>` tag.
6. **Sitemaps carry real `lastModified` dates.** A date that always equals "now" teaches crawlers to ignore it. Google ignores
   `changeFrequency` and `priority`, so leave them out.

## Page metadata

BAD: tags inside the component, no canonical, no social cards.

```tsx
export default function Post() {
  return <head><title>My post</title><meta name="description" content="..." /></head>;
}
```

GOOD: `generateMetadata` with awaited params and a canonical.

```tsx
// app/blog/[slug]/page.tsx
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

export async function generateMetadata(props: PageProps<'/blog/[slug]'>): Promise<Metadata> {
  const { slug } = await props.params;
  const post = await getPost(slug);
  if (!post) notFound();
  return {
    title: post.title,
    description: post.excerpt,
    alternates: { canonical: `/blog/${slug}` },
    openGraph: { type: 'article', title: post.title, description: post.excerpt, publishedTime: post.publishedAt },
    twitter: { card: 'summary_large_image' },
  };
}
```

A colocated `opengraph-image.tsx` supplies `og:image`, so the page does not list it. X falls back to the Open Graph title,
description and image when the `twitter:` tags are absent; add a `twitter-image` file only when the card should differ.

## Structured data

```tsx
import type { Product, WithContext } from 'schema-dts';

function ProductJsonLd({ product }: { product: ProductRow }) {
  const data: WithContext<Product> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    offers: {
      '@type': 'Offer',
      price: (product.priceCents / 100).toFixed(2),
      priceCurrency: product.currency,
      availability: 'https://schema.org/InStock',
    },
  };
  // Escape "<" so a value like "</script>" cannot close the tag.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}
```

## Workflow

1. Read the root layout: `metadataBase`, the title template and site-wide defaults.
2. Add `generateMetadata` (or a static `metadata` export) to each page with a title, description and canonical.
3. Add an `opengraph-image` file for pages that get shared, or one site-wide default in `app/`.
4. Add JSON-LD for the page type (Article, Product, Organization, BreadcrumbList) using `schema-dts` types.
5. Add `app/sitemap.ts` and `app/robots.ts`; add `alternates.languages` when the site has locales.
6. Validate: view source for the rendered tags, Google's Rich Results Test for JSON-LD, Search Console for coverage.

## Which reference

| Task | Read |
| --- | --- |
| Title templates, canonical rules, pagination, Open Graph, Twitter, `opengraph-image`, hreflang | `references/metadata.md` |
| JSON-LD types, rich result eligibility, sitemaps, robots and AI crawlers | `references/structured-data-and-crawling.md` |

Related skills: `nextjs-16` for routing and async params, `performance-optimization` for LCP and images, `i18n-localization` for
locale routing.
