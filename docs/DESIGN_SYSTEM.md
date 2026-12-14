# Design system (Phase 2, step 1)

The tokens live at the top of `site/assets/style.css` in `:root`. Use a token,
not a raw value, in new CSS. Older rules still have raw values; move them to
tokens when you next touch them.

## Colour

The palette is Al Dhafra: dune sand, palm green, and Sadu red, black and cream.

| Token | Use |
|---|---|
| `--sand-50/100/200` | Page, card and border backgrounds |
| `--ink`, `--ink-soft` | Body text and secondary text |
| `--sadu-red` | The one primary button on a page |
| `--oasis` | Links and focus rings |
| `--palm`, `--dune-deep` | Accents and brand |

### Status colours (semantic)

Use these for any state, never a decorative colour.

| Token | Meaning | Salt band |
|---|---|---|
| `--ok` | Fine, no action | Below 2.7 dS/m |
| `--watch` | Keep an eye on it | 2.7–4.5 |
| `--warn` | Act this week | 4.5–7.3 |
| `--bad` | Serious, ask an adviser | Above 7.3 |
| `--est` | Estimated, not official | Estimated farm patches and boundaries |

These map to the existing band scale `--b0` to `--b4`. A status is never shown
by colour alone: it also gets a word or an icon.

## Type scale

The scale is 1.25 (major third), from an 18 px base.

| Token | Size | Use |
|---|---|---|
| `--fs-xs` | 0.8rem | Source lines, captions |
| `--fs-s` | 0.9rem | Notes, nav |
| `--fs-m` | 1rem | Body |
| `--fs-l` | 1.25rem | Lede, card titles |
| `--fs-xl` | 1.563rem | h3 |
| `--fs-2xl` | clamp(1.8rem, 4vw, 2.44rem) | h2 |
| `--fs-3xl` | clamp(2.2rem, 6vw, 3.8rem) | h1 |

Headings use `--serif`; body text uses `--sans`. Each script has its own font
stack:

- Arabic uses Naskh.
- Urdu uses self-hosted Nastaliq, with a taller line height of 2.3.
- Hindi uses Devanagari.

Letter-spacing (`--track`) is 0 for every non-Latin script.

## Spacing: 8 px grid

`--s1` 4px (half step, for icons only) · `--s2` 8px · `--s3` 16px · `--s4` 24px ·
`--s5` 32px · `--s6` 48px · `--s7` 64px · `--s8` 96px.

Section padding is `--s7` (or `--s6` on a phone). Card padding is `--s4`, and
gaps inside a card are `--s3`.

## Motion: two timings

| Token | Value | Use |
|---|---|---|
| `--t-fast` | 160ms ease-out | Buttons, hovers, menus, toggles |
| `--t-slow` | 480ms cubic-bezier(.2,.7,.2,1) | Reveals, panel changes, chart lines |

Loops are limited to the decorative hero sway and the sun glow. All motion
stops under `prefers-reduced-motion: reduce`.

## Components

- **Button.** Use `.btn` with `.btn-primary`, at most one per page, or with `.btn-ghost`. The minimum touch size is 48 px.
- **Small button.** `.btn-small` is used in tools such as the mission and the map. The minimum touch size is 44 px.
- **Card.** It has `--radius` corners, the `--shadow` shadow and a sand-50 or white background.
- **Path card.** `.door` is an icon, a title, one line and an arrow, and is used for navigation.
- **Source line.** `.stats-src` and `.ms-note` are small, `--ink-soft` text. Every number gets one.
- **Label chips.** `.ms-sim` marks something "Simulated". The estimated label marks what is not official.

## Right-to-left

- Use only logical properties (`inset-inline-*`, `margin-inline-*`, `padding-inline-*`, `text-align: start`). Never use left or right in new CSS.
- Arabic and Urdu pages have `dir="rtl"`. Numbers, units and code are wrapped in `dir="ltr"` (or `unicode-bidi: isolate`) so values like `6.2 mS/cm` keep their order.
- Arrows that point "forward" flip in RTL; `[dir=rtl] .btn svg` mirrors them.
- Charts stay left to right (time runs left to right), and their labels are isolated.
