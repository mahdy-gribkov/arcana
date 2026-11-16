# Metadata, canonicals and social cards

Next.js App Router, version 15 or newer (async `params` and `searchParams`).

## Contents
- Root layout defaults
- How metadata merges
- Canonical URLs
- Open Graph and Twitter cards
- Generated OG images
- Language alternates

## Root layout defaults

```tsx
// app/layout.tsx
import type { Metadata } from 'next';

export const metadata: Metadata = {
  metadataBase: new URL('https://example.com'),
  title: { default: 'Example', template: '%s | Example' },
  description: 'What the site is, in one sentence.',
  openGraph: { siteName: 'Example', type: 'website' },
};
```

Read the base URL from configuration when the app runs on several hosts (preview deployments must not claim the production canonical
unless they are blocked from indexing).

## How metadata merges

Metadata is resolved from the root layout down to the page. A nested segment's field replaces the parent's field of the same name,
and objects such as `openGraph` are replaced, not deep-merged: a page that sets `openGraph.title` drops the layout's `openGraph.siteName`
unless it sets it again. Put shared Open Graph fields in a small helper and spread it. `generateMetadata` and the page often read
the same record: identical `fetch` calls are deduplicated within a request, and a database read wrapped in React `cache()` runs once.

## Canonical URLs

| Page kind | Canonical |
| --- | --- |
| Normal page | itself, absolute (relative paths resolve against `metadataBase`) |
| Page 2+ of a list | itself (`/blog?page=2`), not page 1 |
| Duplicate view (print, `?ref=`, sort order) | the original page; add `robots: { index: false }` when it must not rank |
| Locale variant | itself, plus `alternates.languages` for the other locales |

```tsx
// app/blog/page.tsx (paginated)
export async function generateMetadata(props: PageProps<'/blog'>): Promise<Metadata> {
  const { page } = await props.searchParams;
  const pageNumber = Number(page) > 1 ? Number(page) : 1;
  return { alternates: { canonical: pageNumber === 1 ? '/blog' : `/blog?page=${pageNumber}` } };
}

// app/blog/[slug]/print/page.tsx (duplicate)
export async function generateMetadata(props: PageProps<'/blog/[slug]/print'>): Promise<Metadata> {
  const { slug } = await props.params;
  return { alternates: { canonical: `/blog/${slug}` }, robots: { index: false, follow: true } };
}
```

Normalise one form of each URL (trailing slash or not, lowercase) and redirect the others, so the canonical is not fighting a
duplicate that also returns 200.

## Open Graph and Twitter cards

- `openGraph.type` is `article` for posts (add `publishedTime`, `modifiedTime`, `authors`) and `website` elsewhere.
- Images are 1200 by 630 with meaningful `alt`. Keep important text away from the edges; platforms crop.
- `twitter.card: 'summary_large_image'` for a large image. X reads the Open Graph title, description and image when the matching
  `twitter:` tags are missing.
- Check the rendered tags with view-source and the platforms' card debuggers after deploy; caches on the platform side can hold an old
  image for days.

## Generated OG images

Use the `opengraph-image` file convention next to the page; Next.js adds the tags and the size.

```tsx
// app/blog/[slug]/opengraph-image.tsx
import { ImageResponse } from 'next/og';

export const alt = 'Blog post cover';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;              // a Promise from Next.js 16
  const post = await getPost(slug);
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', padding: 80, background: '#0f172a' }}>
        <div style={{ fontSize: 64, fontWeight: 700, color: 'white' }}>{post?.title ?? 'Example'}</div>
      </div>
    ),
    size,
  );
}
```

`ImageResponse` supports a subset of CSS (flexbox, no grid). Load custom fonts explicitly. A route handler at `/api/og?title=...` also
works, but then sanitise and length-limit the query value, because anyone can render any text with your branding.

## Language alternates

```tsx
export const metadata: Metadata = {
  alternates: {
    canonical: '/en/pricing',
    languages: { en: '/en/pricing', he: '/he/pricing', 'x-default': '/en/pricing' },
  },
};
```

Every locale lists all the others and itself; one-way `hreflang` links are ignored. The sitemap can carry the same alternates
(`alternates.languages` on each entry in `sitemap.ts`).
