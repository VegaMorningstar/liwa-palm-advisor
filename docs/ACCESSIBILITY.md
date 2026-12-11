# Accessibility

Target: WCAG 2.2 level AA, in English, Hindi, Arabic and Urdu, in the light and the night theme.

## What the site does

**Reading and language**
- Plain words first; technical words have a dotted line and open a short definition (a button, so it works
  with a keyboard and screen readers). All definitions are also on the glossary page.
- Each language page sets `lang` and `dir`; Arabic and Urdu are right-to-left, Urdu uses a Nastaliq font with
  taller lines. Numbers that must stay left-to-right (readings, units) are marked `dir="ltr"`.
- Search covers all four languages and accepts Arabic, Persian and Hindi digits.

**Finding your way**
- Home has one headline, one button ("Try the demo") and six doors; every door page has breadcrumbs, an
  "On this page" row, "Learn more" sections that open on request, and one next step at the end.
- Skip link, landmarks (`header`, `nav`, `main`, `footer`), one `h1` per page, headings in order.
- 12 common tasks take 3 taps or fewer on a phone in every language: [USABILITY_TASKS.md](USABILITY_TASKS.md).

**Seeing**
- Text contrast meets AA (4.5:1, or 3:1 for large text) in both themes, checked by `scripts/audit_site.py`,
  including the headline over the drawn sky (checked against the real pixels behind each letter).
- Colours never carry meaning alone: salt bands, map layers and harvest bars also have words and numbers.
- Map change colours are orange and blue (safe for the common colour-blindness types).

**Moving and tapping**
- Buttons and controls are at least 44 x 44 px (glossary words inside a sentence are exempt, as WCAG 2.5.8
  allows for inline targets). Everything works with a keyboard; focus is always visible.
- The search dialog and the assistant panel close with Escape and return focus to the button that opened them.

**Motion, battery and data**
- `prefers-reduced-motion`: no animation; wildlife and the night sky stand still; the 3D journey is off by
  default (still pictures instead), and can be turned on by the reader.
- Lite mode (footer button): no moving pictures, no 3D. It turns on by itself when the browser asks to save
  data, and on low battery (20% or less, not charging) unless the reader chose otherwise.
- Pages work without JavaScript (the content is in the HTML); interactive parts say so in a `noscript` note.

**Decoration**
- Palms, camels, houbara bustards, the falcon, the carpet, stars and the 3D canvas are `aria-hidden`; the
  footer says they are decoration, not a record of any farm. Orion's stars are real buttons with names (the three
  belt stars are one button, because they are too close together to tap one by one).

## The 3D journey (proof page)

- Shown only when WebGL works and the reader has not chosen still pictures, Lite mode or reduced motion.
- Every chapter is also a text card with the same information; without 3D each card shows a still picture with
  alt text, and the root-zone controls and data table still work.
- Controls: scroll; chapter buttons 1–4 (`aria-current` on the chapter shown); arrow keys while focus is in the
  journey (up/down: chapter, left/right: turn the view); drag; pause. Chapter changes are announced.
- Labels on the picture say "Real satellite data" (chapter 1) or "Drawing" (chapters 2–4).

## How it is checked

| Check | How | Result (11 Dec 2026) |
|---|---|---|
| Site audit: layout, contrast, tap targets, links, console errors | `python scripts/audit_site.py` (4 languages x 8 pages x 2 themes x 5 screen sizes) | 320 of 320 page checks pass (one fade-in check failed once while the 3D was rendering in software, and passed twice on re-run) |
| axe-core 4 (WCAG 2.0/2.1/2.2 A and AA, best practice) | every page, 4 languages, 2 themes, phone and laptop | 0 violations after fixes (see below) |
| Lighthouse (phone profile, light theme) | home, worker, proof pages | Accessibility 100 on all three |
| Usability tasks | `python scripts/usability_test.py` | 48/48 |

axe findings that were fixed: the chapter buttons' names did not include their visible number; the Hindi logo
link's name did not match its visible text; Orion's belt stars and the map layer choices were too close
together on phones. One axe report remains a false alarm: when the page is scrolled to the top, the layer
choices in chapter 1 are partly under the page header; with chapter 1 on screen axe reports nothing.

pa11y was not run separately: it uses the same axe-core rules as the check above.

## Known gaps
- Hindi, Arabic and Urdu text are drafts until checked by native speakers.
- No test yet with a real screen reader user (VoiceOver, TalkBack, NVDA); planned with the pilot.
- The 3D journey is visual: its information is in the text cards, but the scene itself has no text alternative
  beyond those cards and the stills' alt text.
