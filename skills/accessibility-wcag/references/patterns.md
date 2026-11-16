# Accessible component patterns

Native HTML first. For a custom widget, follow the matching pattern in the WAI-ARIA Authoring Practices Guide (APG,
w3.org/WAI/ARIA/apg/patterns/) or use a maintained headless library that implements it (React Aria, Radix UI, Headless UI, Ariakit),
and test the result with a screen reader anyway.

## Contents
- Forms and errors
- Dialogs
- Menus, listboxes and comboboxes
- Tabs and toolbars (roving tabindex)
- Skip link and landmarks
- Live regions
- Data tables
- Images and icons

## Forms and errors

```tsx
<form noValidate onSubmit={onSubmit}>
  <label htmlFor="email">Email address</label>
  <input
    id="email"
    name="email"
    type="email"
    autoComplete="email"
    required
    aria-invalid={emailError ? true : undefined}
    aria-describedby={emailError ? 'email-hint email-error' : 'email-hint'}
  />
  <p id="email-hint">We send the receipt here.</p>
  {emailError && <p id="email-error" className="text-red-700"><span className="sr-only">Error: </span>{emailError}</p>}

  <label htmlFor="country">Country</label>
  <select id="country" name="country" autoComplete="country" required>
    <option value="">Select a country</option>
    <option value="ca">Canada</option>
  </select>
</form>
```

- Use the native `required` attribute; add `aria-required` only on custom controls.
- `autocomplete` tokens on personal data fields satisfy 1.3.5 and spare users retyping (3.3.7 Redundant Entry).
- On submit with errors, show an error summary at the top that links to each field, move focus to it, and keep each field's message
  next to the field. Do not move focus on every keystroke.
- Group related radio buttons or checkboxes with `<fieldset>` and `<legend>`.
- Never block paste in password or code fields (3.3.8 Accessible Authentication).

## Dialogs

Prefer `<dialog>` with `showModal()` (see `../SKILL.md`). It gives a focus trap, an inert background, Escape to close and focus
restoration. If you must build one by hand: `role="dialog"`, `aria-modal="true"`, an accessible name (`aria-labelledby`), move focus in
on open, set `inert` on the rest of the page, close on Escape, and return focus to the trigger. Do not open dialogs on page load.

## Menus, listboxes and comboboxes

- A list of navigation links is `<nav><ul><li><a>`, not `role="menu"`. `role="menu"` is for application menus with arrow-key navigation.
- A plain choice from a short list is a native `<select>`. It is accessible on every platform and works on mobile without extra code.
- A searchable or styled picker is the APG combobox pattern: focus stays in the `<input>`, `aria-expanded`, `aria-controls` the
  `role="listbox"`, `aria-activedescendant` points at the highlighted `role="option"`, arrow keys move the highlight, Enter selects,
  Escape closes. This is hard to get right by hand; use a tested library.

BAD: a clickable list with no roles, no focus and no keys.

```tsx
<div onClick={toggle}>{options.map((o) => <div key={o} onClick={() => choose(o)}>{o}</div>)}</div>
```

GOOD: the native control, styled.

```tsx
<label htmlFor="sort">Sort by</label>
<select id="sort" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
  <option value="newest">Newest</option>
  <option value="price">Price</option>
</select>
```

## Tabs and toolbars (roving tabindex)

One Tab stop for the whole group; arrow keys move inside it.

```tsx
function Toolbar({ items }: { items: { id: string; label: string; onSelect: () => void }[] }) {
  const [active, setActive] = useState(0)
  const refs = useRef<(HTMLButtonElement | null)[]>([])

  function onKeyDown(event: React.KeyboardEvent, index: number) {
    const last = items.length - 1
    const next =
      event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : null
    if (next === null) return
    event.preventDefault()
    setActive(next)
    refs.current[next]?.focus()
  }

  return (
    <div role="toolbar" aria-label="Formatting">
      {items.map((item, index) => (
        <button
          key={item.id}
          ref={(el) => { refs.current[index] = el }}
          type="button"
          tabIndex={index === active ? 0 : -1}
          onKeyDown={(event) => onKeyDown(event, index)}
          onClick={item.onSelect}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}
```

Tabs follow the same keys with `role="tablist"`, `role="tab"` with `aria-selected` and `aria-controls`, and `role="tabpanel"` with
`aria-labelledby`.

## Skip link and landmarks

```tsx
<a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-white focus:p-3">
  Skip to main content
</a>
<header>...</header>
<nav aria-label="Main">...</nav>
<main id="main" tabIndex={-1}>...</main>
<footer>...</footer>
```

One `<main>` per page, one `<h1>`, headings in order without skipped levels. Label repeated landmarks (`aria-label="Main"`,
`aria-label="Footer"`).

## Live regions

- The region must exist in the DOM before its text changes; render the empty container on mount and update its text later. A region
  that mounts together with its message is often not announced.
- `role="status"` (polite) for success, progress and counts. `role="alert"` (assertive, interrupts) only for errors that need
  attention now. Do not add `aria-live` on top of these roles; they imply it.
- Keep announcements short and do not announce on every keystroke.

```tsx
<div role="status" aria-atomic="true" className="sr-only">{statusMessage}</div>
```

## Data tables

Use `<table>` with `<caption>`, `<th scope="col">` for column headers and `<th scope="row">` for the first cell of each row. Do not use
tables for layout, and do not build data tables from `div`s with ARIA grid roles unless the table is interactive.

## Images and icons

- Informative image: `alt` states the information ("Sales rose 40% in Q4"), not the file ("chart.png").
- Decorative image: `alt=""`. That is enough; `role="presentation"` is redundant.
- Icon-only button: an accessible name on the button (`aria-label="Close"` or visually hidden text) and `aria-hidden="true"` on the
  SVG.
- Do not add `aria-label` that repeats the visible text, and never make the accessible name differ from the visible label (2.5.3).
