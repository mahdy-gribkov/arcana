# Testing accessibility

Automated rules find the mechanical part (missing names, contrast, invalid ARIA). Keyboard and screen reader checks find the rest.
Run both; never report "accessible" from an axe pass alone.

## Contents
- axe in end-to-end tests
- axe in component tests
- Reading axe results
- Manual keyboard check
- Manual screen reader check

## axe in end-to-end tests

```ts
// e2e/a11y.spec.ts
import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const ROUTES = ['/', '/pricing', '/login'] as const

for (const route of ROUTES) {
  test(`no WCAG 2.2 AA violations on ${route}`, async ({ page }) => {
    await page.goto(route)
    await expect(page.getByRole('main')).toBeVisible()
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
    expect(results.violations).toEqual([])
  })
}
```

- Scan each state that matters, not only the first paint: open the dialog, show the validation errors, expand the menu, then scan.
- Keep one route list that the suite walks, so a new route is checked by default.
- Exclude a third-party widget with `.exclude(selector)` only with a comment naming the owner and the issue filed with them.

## axe in component tests

```tsx
// SignupForm.dom.test.tsx (vitest with jsdom)
import { render } from '@testing-library/react'
import axe from 'axe-core'
import { expect, it } from 'vitest'

it('signup form has no axe violations', async () => {
  const { container } = render(<SignupForm />)
  const results = await axe.run(container)
  expect(results.violations.map((violation) => violation.id)).toEqual([])
})
```

Calling `axe-core` directly avoids a wrapper package; `jest-axe` adds a `toHaveNoViolations` matcher for Jest. jsdom does no layout, so contrast and some visibility rules cannot run there; contrast is covered by
the end-to-end scan. Cypress users run `cypress-axe` (`cy.injectAxe()` then `cy.checkA11y()`).

## Reading axe results

Each violation lists the rule id, the impact (`critical`, `serious`, `moderate`, `minor`), the failing nodes and a help URL. Fix by
rule, not by node: one missing label pattern often explains twenty nodes. `incomplete` results need a human decision (for example
contrast over a background image); do not ignore them silently.

## Manual keyboard check

1. Unplug the mouse (or do not touch it). Start at the address bar and press Tab through the whole task.
2. Every interactive element receives focus in reading order, and the focus indicator is clearly visible.
3. Enter and Space activate buttons; Enter follows links; arrow keys work inside menus, tabs, radios and listboxes.
4. Escape closes dialogs, menus and popovers, and focus returns to the control that opened them.
5. Nothing traps focus except an open modal dialog, and nothing focusable hides behind a closed one.
6. Sticky headers or footers never cover the focused element.

## Manual screen reader check

| Platform | Screen reader | Browser |
| --- | --- | --- |
| Windows | NVDA (free) or JAWS | Firefox or Chrome |
| macOS, iOS | VoiceOver (built in) | Safari |
| Android | TalkBack (built in) | Chrome |

Check that headings and landmarks give an outline of the page, every control announces a name, role and state ("Delete, button";
"Email address, edit text, required, invalid entry"), dialogs announce their title when they open, and status messages are read once
without moving focus.
