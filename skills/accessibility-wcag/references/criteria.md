# WCAG 2.2 criteria that matter most in web apps

Source: WCAG 2.2 (W3C Recommendation) and its Understanding documents at w3.org/WAI/WCAG22/Understanding/. Cite the criterion number
with each finding.

## Contents
- Frequent failures
- New in WCAG 2.2
- Contrast
- Target size
- Motion and animation
- Zoom and reflow
- Fix priority

## Frequent failures

| Criterion | Level | Typical failure |
| --- | --- | --- |
| 1.1.1 Non-text Content | A | image or icon button without a text alternative |
| 1.3.1 Info and Relationships | A | visual headings, lists or labels with no matching markup |
| 1.3.5 Identify Input Purpose | AA | personal data fields without `autocomplete` |
| 1.4.1 Use of Color | A | error or status shown by color only |
| 1.4.3 Contrast (Minimum) | AA | gray text on white below 4.5:1 |
| 1.4.10 Reflow | AA | horizontal scrolling at 320 CSS px wide |
| 1.4.11 Non-text Contrast | AA | input borders, icons or focus rings below 3:1 |
| 2.1.1 Keyboard | A | `div` with `onClick`, drag-only interaction |
| 2.4.3 Focus Order | A | focus jumps behind an open dialog |
| 2.4.7 Focus Visible | AA | `outline: none` with no replacement |
| 2.5.3 Label in Name | A | `aria-label` that differs from the visible text |
| 3.3.1 Error Identification | A | error not described in text |
| 3.3.2 Labels or Instructions | A | placeholder used as the only label |
| 4.1.2 Name, Role, Value | A | custom widget without role, state or name |

WCAG 2.2 removed 4.1.1 Parsing; do not report it.

## New in WCAG 2.2

| Criterion | Level | What it asks |
| --- | --- | --- |
| 2.4.11 Focus Not Obscured (Minimum) | AA | the focused element is not entirely hidden by sticky headers, banners or chat widgets |
| 2.5.7 Dragging Movements | AA | anything done by dragging also works with single clicks or taps |
| 2.5.8 Target Size (Minimum) | AA | pointer targets at least 24 by 24 CSS px, or enough spacing |
| 3.2.6 Consistent Help | A | help links or contact options sit in the same place on every page |
| 3.3.7 Redundant Entry | A | do not make users retype information they already gave in the same process |
| 3.3.8 Accessible Authentication (Minimum) | AA | no cognitive test to log in; allow paste and password managers |

Level AAA additions (2.4.12, 2.4.13, 3.3.9) are optional unless a contract requires them.

## Contrast

| Content | Minimum ratio (AA) |
| --- | --- |
| Normal text | 4.5:1 |
| Large text: at least 24 CSS px regular, or at least 18.66 CSS px (14 pt) bold | 3:1 |
| UI component boundaries, icons, focus indicators, chart lines that carry meaning | 3:1 against adjacent colors |

18 px bold is not large text; it needs 4.5:1. Measure the real foreground and background, including text over images and gradients
(take the worst spot). Disabled controls are exempt, but placeholder text that conveys information is not.

```css
/* About 17:1 on white */
.body-text { color: #1a1a1a; }
/* About 5.6:1 with white text: passes for normal text */
.button-primary { background: #0066cc; color: #fff; }
```

## Target size

2.5.8 asks for at least 24 by 24 CSS px per pointer target, or a 24 px circle around each small target that does not overlap another
target. Inline links in a sentence are exempt. 44 by 44 is the AAA level (2.5.5) and a sensible default for touch screens.

## Motion and animation

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

- Anything that moves for more than 5 seconds next to other content needs pause, stop or hide (2.2.2).
- Nothing flashes more than three times a second (2.3.1).
- Parallax and large motion respect `prefers-reduced-motion`.

## Zoom and reflow

At 200% browser zoom nothing is clipped or overlapping (1.4.4). At 320 CSS px wide, content reflows into one column without horizontal
scrolling, except for content that needs two dimensions such as data tables and maps (1.4.10). Text spacing overrides (1.4.12) must not
cut off text, so avoid fixed heights on text containers.

## Fix priority

1. Blockers: a task that cannot be done with a keyboard or a screen reader (missing names, keyboard traps, unlabeled form fields).
2. Focus and structure: focus order, visible focus, headings and landmarks, dialog focus management.
3. Perception: contrast, color-only meaning, motion.
4. Enhancements and AAA items.
