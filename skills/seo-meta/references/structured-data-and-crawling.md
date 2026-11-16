# Structured data, sitemaps and robots

## Contents
- JSON-LD rules
- Common types
- Rich result eligibility
- sitemap.ts
- robots.ts
- Checking the result

## JSON-LD rules

- Use the `schema.org` vocabulary with `'@context': 'https://schema.org'` and a concrete `'@type'`. Type it with `schema-dts`
  (`WithContext<Article>`), so a wrong property is a compile error.
- Mark up only what the page shows. Hidden or contradicting markup is a spam signal and can cost the page its rich results.
- Escape the serialized JSON before placing it in `<script type="application/ld+json">`: replace `<` with `<`. A title containing
  `</script>` would otherwise close the tag and become an XSS vector.
- Dates are ISO 8601 with a time zone. Prices are strings with the decimal point (`"19.99"`) plus `priceCurrency` as an ISO 4217 code.
  Availability is a full URL such as `https://schema.org/InStock`.
- One block per entity is fine; several blocks on one page are fine. Connect them with `@id` when they refer to each other.

## Common types

```ts
import type { Article, BreadcrumbList, Organization, WithContext } from 'schema-dts';

export function articleJsonLd(post: { title: string; url: string; publishedAt: string; updatedAt: string; author: string; image: string }): WithContext<Article> {
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: post.title,
    image: [post.image],
    datePublished: post.publishedAt,
    dateModified: post.updatedAt,
    author: [{ '@type': 'Person', name: post.author }],
    mainEntityOfPage: { '@type': 'WebPage', '@id': post.url },
  };
}

export const organizationJsonLd: WithContext<Organization> = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'Example',
  url: 'https://example.com',
  logo: 'https://example.com/logo.png',
};

export function breadcrumbJsonLd(items: { name: string; url: string }[]): WithContext<BreadcrumbList> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({ '@type': 'ListItem', position: index + 1, name: item.name, item: item.url })),
  };
}
```

Put `Organization` once (home or about page); put `Article`, `Product` or `BreadcrumbList` on the pages they describe.

## Rich result eligibility

Valid markup does not guarantee a rich result. Google decides per type and per site, and it has narrowed several types: FAQ rich results
show only for well-known government and health sites, HowTo rich results are gone, and other types have been retired since. Check
Google's Search Gallery for the types it still supports before promising a rich result, and keep the markup anyway when it describes
the page accurately, since other consumers read it.

## sitemap.ts

```ts
// app/sitemap.ts
import type { MetadataRoute } from 'next';

const BASE_URL = 'https://example.com';
const STATIC_PAGES_UPDATED_AT = '2026-01-15'; // change when the static pages change

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const posts = await getPublishedPosts();
  return [
    { url: BASE_URL, lastModified: STATIC_PAGES_UPDATED_AT },
    { url: `${BASE_URL}/about`, lastModified: STATIC_PAGES_UPDATED_AT },
    ...posts.map((post) => ({ url: `${BASE_URL}/blog/${post.slug}`, lastModified: post.updatedAt })),
  ];
}
```

- List only canonical, indexable URLs that return 200. No redirects, no `noindex` pages, no parameters.
- A sitemap holds at most 50,000 URLs or 50 MB uncompressed. Split larger sets with `generateSitemaps`; in Next.js 16 the `id` it passes
  is a Promise.
- Leave out `changeFrequency` and `priority`: Google ignores both.

## robots.ts

```ts
// app/robots.ts
import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: '*', allow: '/', disallow: ['/api/', '/admin/'] },
      { userAgent: 'GPTBot', disallow: ['/'] }, // example: opt out of one AI crawler; remove to allow it
    ],
    sitemap: 'https://example.com/sitemap.xml',
  };
}
```

- `robots.txt` controls crawling, not indexing. A page blocked in robots can still appear in results from links; use
  `robots: { index: false }` metadata (and let it be crawled) to keep it out.
- Never disallow the CSS and JavaScript the page needs to render.
- AI crawlers publish their own user-agent tokens; decide per crawler and check each vendor's documentation for the token names,
  because they change.
- Block preview and staging hosts entirely (robots plus authentication), so they never compete with production.

## Checking the result

1. View source on the deployed page: one `<title>`, one description, one canonical, the Open Graph tags and the JSON-LD.
2. Run Google's Rich Results Test and the Schema Markup Validator on the URL.
3. Fetch `/sitemap.xml` and `/robots.txt` from production and confirm the absolute URLs use the production host.
4. Submit the sitemap in Search Console and watch the Pages report for "Duplicate without user-selected canonical".
