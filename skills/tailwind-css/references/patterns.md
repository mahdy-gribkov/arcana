# Tailwind v4 patterns

Examples use Tailwind v4 syntax and the `cn()` helper from `SKILL.md`.

## Contents
- Responsive design
- Container queries
- Dark mode with a toggle
- Custom utilities and plugins
- Animation tokens
- Arbitrary values and CSS variables
- Dynamic classes and extra sources
- Troubleshooting

## Responsive design

Unprefixed classes are the mobile base. Each prefix means "from this width up".

```tsx
// BAD: desktop first, the base is never overridden the way the author expects
<div className="grid-cols-4 md:grid-cols-2 sm:grid-cols-1" />

// GOOD: mobile first
<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" />
```

Add or change breakpoints with `--breakpoint-*` in `@theme`. Use a `max-md:` variant only for a rule that must stop at a width.

## Container queries

Built in to v4; no plugin.

```tsx
// BAD: viewport breakpoints on a card that also lives in a narrow sidebar
<div className="p-4 md:p-6 lg:p-8" />

// GOOD: the card responds to its own container
<div className="@container">
  <div className="p-4 @md:p-6 @lg:p-8">
    <h2 className="text-lg @md:text-xl">Title</h2>
  </div>
</div>
```

## Dark mode with a toggle

```css
@import "tailwindcss";
@custom-variant dark (&:where(.dark, .dark *));
```

```tsx
<div className="bg-white text-gray-900 dark:bg-gray-900 dark:text-gray-100">Content</div>
```

- Set or remove `dark` on `<html>` before first paint (a small inline script or a theme library), and add `suppressHydrationWarning` to
  `<html>` in React when the class is set before hydration.
- Never hardcode `className="dark"` in a layout: that locks dark mode on.
- Without the `@custom-variant` line, `dark:` follows the operating system setting.

## Custom utilities and plugins

```css
@import "tailwindcss";
@plugin "@tailwindcss/typography";
@plugin "@tailwindcss/forms";

@utility glass {
  backdrop-filter: blur(12px);
  background-color: rgb(255 255 255 / 0.1);
  border: 1px solid rgb(255 255 255 / 0.2);
}
```

A `@utility` works with every variant (`hover:glass`, `md:glass`). To keep a v3 JS config or plugin during a migration, load it with
`@config "../tailwind.config.ts";` or `@plugin "./my-plugin.js";`.

## Animation tokens

```css
@theme {
  --animate-fade-in: fade-in 0.3s ease-out;

  @keyframes fade-in {
    from { opacity: 0; transform: translateY(8px); }
    to { opacity: 1; transform: translateY(0); }
  }
}
```

```tsx
<div className="animate-fade-in motion-reduce:animate-none">Content</div>
```

## Arbitrary values and CSS variables

```css
@theme {
  --header-height: 4rem;
}
```

```tsx
// BAD: magic numbers
<section className="h-[calc(100vh-64px)] pt-[72px]" />

// GOOD: named variables; pt-(--x) is the v4 shorthand for pt-[var(--x)]
<section className="h-[calc(100vh-var(--header-height))] pt-(--header-height)" />
```

## Dynamic classes and extra sources

```tsx
const TONE = {
  error: 'bg-red-100 text-red-800',
  success: 'bg-green-100 text-green-800',
  info: 'bg-blue-100 text-blue-800',
} as const;

export function Alert({ tone, children }: { tone: keyof typeof TONE; children: React.ReactNode }) {
  return <div role="status" className={cn('rounded-md p-3', TONE[tone])}>{children}</div>;
}
```

```css
@import "tailwindcss";
@source "../node_modules/@acme/ui";                   /* a package ignored by default */
@source inline("bg-{red,green,blue}-{100,500}");      /* classes that exist only at runtime (v4.1+) */
```

Automatic detection respects `.gitignore` and skips `node_modules` and binary files, so a dependency that ships Tailwind classes needs
`@source`.

## Troubleshooting

**Classes do not apply**
1. The CSS entry has `@import "tailwindcss";` and the app imports that file once.
2. The build plugin (`@tailwindcss/vite` or `@tailwindcss/postcss`) is installed and registered.
3. The file that uses the class is not in an ignored path; add `@source` if it is.
4. A later or more specific rule is not overriding the utility (check the computed styles).
5. Clear the framework cache (for example `.next`) and rebuild.

**Two classes fight**: route the list through `cn()` so `tailwind-merge` drops the earlier one.

**Dark mode does not switch**: add the `@custom-variant dark` line for a toggle, and confirm `<html>` actually gets the `dark` class.
