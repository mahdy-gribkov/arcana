---
name: accessibility-wcag
description: "Audits and fixes web accessibility against WCAG 2.2 level AA: semantic HTML, accessible names, ARIA roles and states, keyboard access and focus management, dialogs, forms and error messages, live regions, color contrast, target size, reduced motion, and automated checks with axe. Use when reviewing or writing HTML, JSX or CSS for accessibility, fixing axe, Lighthouse or WAVE findings, building an accessible modal, menu, tabs, combobox or form, or when someone mentions a11y, WCAG, screen readers, keyboard access or contrast. Not for performance tuning (performance-optimization), general React re-render issues, or legal advice on which accessibility law applies."
metadata:
  tags: accessibility web design
---

# Accessibility (WCAG 2.2 AA)

The default target is WCAG 2.2 level AA, which also satisfies 2.1 AA. If a contract or law names another version, use that one and say
so. Native HTML first: a real `<button>`, `<a href>`, `<label>`, `<dialog>` or `<select>` brings keyboard support, focus and screen
reader semantics for free. ARIA only fills gaps HTML cannot, and wrong ARIA is worse than none.

## Rules that catch most failures

1. Every interactive element is a native control or has the full ARIA role, state and keyboard pattern from the WAI-ARIA Authoring
   Practices Guide (APG).
2. Every control has an accessible name; every form field has a visible `<label>`. Placeholder text is not a label.
3. Every action works with the keyboard alone, in a logical order, with a visible focus indicator.
4. Focus moves into a dialog when it opens and returns to the trigger when it closes; the page behind is inert.
5. Errors and status are not conveyed by color alone and are announced (`aria-describedby`, `aria-invalid`, a live region).
6. Text contrast is at least 4.5:1, large text 3:1, and UI parts and focus indicators 3:1 against what is next to them.
7. Images have `alt` that says what they convey, or `alt=""` when decorative.

## A button and a dialog

BAD: a clickable `div` and a hand-built modal with no semantics.

```tsx
<div className="btn" onClick={onDelete}>Delete</div>
<div className="modal"><div className="title">Delete project?</div>...</div>
```

GOOD: a real button, and the native `<dialog>` opened with `showModal()`, which makes the rest of the page inert (so Tab stays in the
dialog and the browser's own UI) and closes on Escape.

```tsx
'use client'
import { useEffect, useRef } from 'react'

export function ConfirmDelete({ open, onConfirm, onClose }: { open: boolean; onConfirm: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
      cancelRef.current?.focus()
    }
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog ref={ref} aria-labelledby="confirm-title" onClose={onClose}>
      <h2 id="confirm-title">Delete project?</h2>
      <p id="confirm-warning"><strong>Warning:</strong> this cannot be undone.</p>
      <button type="button" ref={cancelRef} onClick={onClose}>Cancel</button>
      <button type="button" onClick={onConfirm} aria-describedby="confirm-warning">Delete</button>
    </dialog>
  )
}
```

The browser returns focus to the element that opened a modal `<dialog>` when it closes. Put initial focus on the least destructive
action, after `showModal()`: React's `autoFocus` focuses on mount, while the dialog is still closed and its buttons cannot take focus.

## Workflow

1. **Automated pass.** Run axe (browser extension, `@axe-core/playwright` or a unit test) and Lighthouse. Automation finds a fraction
   of issues; a clean report is a starting point, not a pass.
2. **Keyboard pass.** Tab through the whole flow: order, visible focus, no traps, Escape closes overlays, every action reachable.
3. **Screen reader pass.** NVDA with Firefox or Chrome on Windows, VoiceOver with Safari on macOS and iOS, TalkBack on Android. Check
   names, roles, states and announcements.
4. **Visual pass.** Contrast, 200% zoom and 320 CSS px reflow without horizontal scrolling, `prefers-reduced-motion`, focus not hidden
   by sticky headers.
5. **Fix in priority order**: blockers (no keyboard or screen reader access to a task), then focus and names, then contrast, then
   enhancements. Cite the success criterion number with each finding.
6. **Lock it in** with an axe check in the end-to-end suite so the fix does not regress.

## Which reference

| Task | Read |
| --- | --- |
| Forms, errors, dialogs, menus, tabs, comboboxes, toolbars, skip links, live regions, tables | `references/patterns.md` |
| Success criteria, contrast math, target size, motion, what changed in WCAG 2.2 | `references/criteria.md` |
| axe in unit and end-to-end tests, manual screen reader checks, reading the results | `references/testing.md` |

Related skills: `tailwind-css` for focus and motion utilities, `testing` for the test suites, `i18n-localization` for `lang`, `dir`
and right-to-left layout.
