---
name: tailwind-css
description: "Writes, reviews and upgrades Tailwind CSS v4 code: the CSS-first setup (@import, @theme, @utility, @custom-variant, @plugin, @source), design tokens, the cn() class merge helper, mobile-first responsive classes, class-based dark mode, container queries, cva variant components, and the v3 to v4 migration. Use when styling with Tailwind, a class does not apply or two classes conflict, setting up or upgrading Tailwind, adding tokens, dark mode or a reusable styled component, or reviewing className code. Not for plain CSS or CSS Modules without Tailwind, accessibility audits (accessibility-wcag) or RTL layout (i18n-localization)."
metadata:
  tags: css tailwind design web
  companions: nextjs-16
---

# Tailwind CSS v4

Tailwind v4 is configured in CSS, not in `tailwind.config.*`. Before writing a class, read `package.json` and the main CSS file: a
`tailwind.config.*` without `@config`, or `@tailwind base` directives, means the project is still on v3. Use the project's version;
migrate only when asked (`references/v3-to-v4.md`).

## Setup and tokens

BAD: v3 directives and a JS config for tokens.

```css
@tailwind base;
@tailwind components;
@tailwind utilities;
/* plus tailwind.config.ts with content: [...] and theme.extend */
```

GOOD: one import, tokens in `@theme`.

```css
@import "tailwindcss";

@theme {
  --color-brand-500: oklch(0.62 0.19 260);
  --color-brand-700: oklch(0.45 0.17 262);
  --font-display: "Inter", sans-serif;
  --breakpoint-xs: 30rem;
}
```

Each `@theme` variable in a known namespace creates utilities (`bg-brand-500`, `font-display`, `xs:flex`) and a CSS variable
(`var(--color-brand-500)`). Install the build plugin, not the core package as a PostCSS plugin: `@tailwindcss/vite` for Vite,
`@tailwindcss/postcss` for Next.js and other PostCSS setups. Source files are detected automatically; there is no `content` array.

## Merge classes with cn()

BAD: string concatenation leaves both `p-4` and `p-8`, and CSS order picks the winner.

```tsx
<div className={`p-4 rounded-lg ${className}`} />
```

GOOD: `clsx` plus `tailwind-merge`, so the caller's class wins.

```tsx
// lib/cn.ts
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// <Card className="p-8" /> renders p-8 only
export function Card({ className }: { className?: string }) {
  return <div className={cn('p-4 rounded-lg bg-white shadow-sm', className)} />;
}
```

Use a `tailwind-merge` major that matches the Tailwind major (v3 of tailwind-merge for Tailwind v4).

## Rules that bite

1. **Complete class names only.** Tailwind scans text, so `` `bg-${color}-500` `` never generates. Map values to full class strings,
   or list runtime-only classes with `@source inline("bg-{red,green}-500")` (v4.1+).
2. **Mobile first.** An unprefixed class is the base; `md:` means "from md up". Never write `grid-cols-4 md:grid-cols-2`.
3. **Dark mode** follows `prefers-color-scheme` by default. For a toggle, add `@custom-variant dark (&:where(.dark, .dark *));` and set
   the `dark` class on `<html>` from a script, never hardcoded.
4. **Keep the focus indicator.** v4 `outline-none` removes the outline completely; use `focus-visible:outline-hidden` together with a
   visible `focus-visible:ring-2`. The rules for focus and contrast are in the `accessibility-wcag` skill.
5. **Components over `@apply`.** Repeated class lists become a component (with `cva` for variants) or a `@utility`. Keep `@apply` for
   markup you do not control.
6. **Pair motion with `motion-reduce:`** so users who ask for less motion get none.
7. **Logical utilities for direction-aware spacing**: `ms-*`, `pe-*`, `text-start`, and `inset-s-*` / `inset-e-*` (Tailwind 4.2+;
   `start-*` and `end-*` are deprecated there).

## Workflow

1. Check the Tailwind version and the CSS entry file; confirm the build plugin is registered.
2. Grep `className` for concatenation and dynamic fragments; route them through `cn()` and full class strings.
3. Move magic values into `@theme` tokens or CSS variables (`pt-(--header-height)`).
4. Replace repeated class lists with a component or `@utility`.
5. Check dark mode, `focus-visible` states and `motion-reduce:` on every interactive element touched.
6. Run the build and look at the page at a narrow and a wide width.

## Which reference

| Task | Read |
| --- | --- |
| Responsive, container queries, dark mode toggle, `@utility`, `@plugin`, animation tokens, arbitrary values, troubleshooting | `references/patterns.md` |
| A `cva` variant component and an accessible input | `references/components.md` |
| Upgrading from v3: the upgrade tool, renamed utilities, behaviour changes | `references/v3-to-v4.md` |
