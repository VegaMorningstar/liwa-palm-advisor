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
- Home has one headline, one button ("Try the demo") and six doors (the only place the six pages are listed on
  that page). Every door page has its title and a one-line answer; longer pages add an "On this page" bar that
  stays under the header while scrolling and marks the section being read; "Learn more" sections open on
  request, and each page ends with one next step.
- On laptops and tablets (720 px and wider) the six doors are a visible bar in the header, with the current page
  highlighted; below 720 px they are behind the menu button. On phones the language choice is a small menu
  showing the current language, so the header is not crowded.
- Skip link, landmarks (`header`, `nav`, `main`, `footer`), one `h1` per page, headings in order.
- 12 common tasks take 3 taps or fewer on a phone in every language: [USABILITY_TASKS.md](USABILITY_TASKS.md).

**Seeing**
- Text contrast meets AA (4.5:1, or 3:1 for large text) in both themes, checked by `scripts/audit_site.py`
  for every text element down the whole page. Where the background is a gradient (the night sky gets lighter
  and darker down the page), the check uses the worst colour of that gradient. The headline over the drawn sky
  is checked against the real pixels behind each letter.
- Colours never carry meaning alone: salt bands, map layers and harvest bars also have words and numbers.
- Map change colours are orange and blue (safe for the common colour-blindness types).

**Moving and tapping**
- Buttons and controls are at least 44 x 44 px (glossary words inside a sentence are exempt, as WCAG 2.5.8
  allows for inline targets). Everything works with a keyboard; focus is always visible.
- When the 3D journey's floating chapter bar is showing, focused controls scroll in above it, never behind it.
- The search dialog and the assistant panel close with Escape and return focus to the button that opened them.

**Motion, battery and data**
- `prefers-reduced-motion`: no animation; wildlife and the night sky stand still; the 3D journey is off by
  default (still pictures instead), and can be turned on by the reader.
- Lite mode (footer button): no moving pictures, no 3D. It turns on by itself when the browser asks to save
  data, and on low battery (20% or less, not charging) unless the reader chose otherwise.
- Pages work without JavaScript (the content is in the HTML); interactive parts say so in a `noscript` note.

**Decoration**
- The Sadu trim on the footer, the faint Sadu dividers between sections and the mashrabiya lattice on the
  3D loading screen are CSS backgrounds: nothing for a screen reader, no extra download, no motion.
- Night theme: a warm moonlit desert (navy sky, desaturated sand), not a purple one; the wildlife is dimmed
  to match. Contrast is checked in both themes by the audit.
- Palms, camels, houbara bustards, the falcon, the carpet, stars and the 3D canvas are `aria-hidden`; the
  footer says they are decoration, not a record of any farm. Orion's stars are real buttons with names (the three
  belt stars are one button, because they are too close together to tap one by one).

**Audio descriptions** (`scripts/audio_desc.py`)
- The 3D journey (including the fork in the root zone), the problem animation and the WhatsApp demo each start
  with an audio description in the page's language: a plain `<audio controls>` player (keyboard and screen
  reader use come from the browser) and the full transcript under it. Nothing downloads until play is pressed.
- What you hear and what you read come from the same strings, so they cannot drift apart: the build shows the
  player only when the audio matches the current text, otherwise the transcript alone.
- The voices are computer-generated (Microsoft neural voices through the edge-tts package) and the page says
  so. They need a native-speaker check in Hindi, Arabic and Urdu, like the rest of the translations.

## The 3D journey (proof page)

- Two tiers, chosen by what the device and connection can carry, not by screen size:
  - high: the WebGL journey, when WebGL works and none of the light-tier conditions hold;
  - light: still pictures for chapters 1–3 and, in chapter 4, the fork drawn in 2D (`rz/fork2d.js`) that
    follows the same sliders and model. Light when Lite mode, reduced motion or Save-Data is on, on a 2G/3G
    connection, or with under 4 GB of memory or under 4 processor cores. The reader can still switch with the
    3D / pictures button. The light tier never downloads the 3D bundle.
- The 2D fork's falling drops stop under reduced motion and Lite mode (a still drawing remains); the canvas is
  `aria-hidden` because the numbers beside it carry the same facts.
- 3D is shown only when WebGL works and the reader has not chosen still pictures, Lite mode or reduced motion.
- Every chapter is also a text card with the same information; without 3D each card shows a still picture with
  alt text, and the root-zone controls and data table still work.
- Controls: scroll; chapter buttons 1–4 (`aria-current` on the chapter shown); arrow keys while focus is in the
  journey (up/down: chapter, left/right: turn the view); drag; pause. Chapter changes are announced.
- Labels on the picture say "Real satellite data" (chapter 1) or "Drawing" (chapters 2–4).
- A "Skip the journey" link at its start goes straight to the map.
- Chapter 4's soil salt number is styled as soil (earth colours) with a note under it: it is not the meter's
  water number, so it must not be read against the water salt bands.

## How it is checked

| Check | How | Result (11 Dec 2026) |
|---|---|---|
| Site audit: layout, contrast, tap targets, links, console errors, offline copy | `python scripts/audit_site.py` (4 languages x 8 pages x 2 themes x 5 screen sizes, plus the offline check) | 321 of 322 checks pass on the full run; the one failure (Urdu proof page, night, 1920 px: a fade-in still running while the 3D rendered in software, and a connection dropped by the local test server) passed on two re-runs |
| Offline copy | part of the audit: the service worker registers and takes over the page; after one online visit per language, every home page and a never-visited door page open with the network off | pass |
| axe-core 4 (WCAG 2.0/2.1/2.2 A and AA, best practice) | every page, 4 languages, 2 themes, at 390, 1024 and 1366 px | 0 violations |
| Lighthouse (phone profile, light theme) | home, how, proof pages | Accessibility 100 on all three; performance 97, 97, 91 |
| Usability tasks | `python scripts/usability_test.py` | 48/48 |
| Audio descriptions | part of the audit: each animated or playable section starts with a transcript and a named player whose file loads | see the latest run below |
| Light tier | proof page with 2 GB memory reported, 4x CPU slowdown and a slow 4G connection | light tier chosen, 3D bundle not downloaded, 2D fork drawn, no console errors |
| Keyboard focus in the 3D journey | focus each control on a phone with 3D on | none ends up behind the floating chapter bar |

axe findings that were fixed: the chapter buttons' names did not include their visible number; the Hindi logo
link's name did not match its visible text; Orion's belt stars and the map layer choices were too close
together on phones. The map layer choices in the 3D journey are now whole-pill targets (about 99 x 57 px),
so they stay large enough even while the floating chapter bar passes over part of them.

The assistant launcher has an explicit name ("Ask Jamal, project helper chat", in each language) that starts
with its visible words.

pa11y was not run separately: it uses the same axe-core rules as the check above.

## Known gaps
- Hindi, Arabic and Urdu text are drafts until checked by native speakers; this includes the audio
  descriptions, which are computer voices and have not been listened to by a native speaker yet.
- No test yet with a real screen reader user (VoiceOver, TalkBack, NVDA); planned with the pilot.
- The 3D journey is visual: its information is in the text cards, but the scene itself has no text alternative
  beyond those cards and the stills' alt text.

## Home page: three acts

The home page is a hero followed by three sections: the problem, the research, the solution. The "50 km²" figure comes from the same satellite file as the map on the proof page, rounded to 5 km², and always sits next to the line that a satellite sees plants, not salt. The cracked-salt background and the dune-ridge dividers are static drawings: they do not move, so there is no reduced-motion or Lite-mode variant to maintain. Hindi, Arabic and Urdu copy for the acts is a draft until a native speaker has read it.

## Farm dashboard

One page (`/dashboard/`), one map, two reading speeds. The glance is the coloured block outlines and pins plus one count ("n of N blocks look weaker than usual"); the dive is a panel with the numbers, small charts, the weekly water need and the soil survey, folded away until asked for.

- **Keyboard and screen readers:** the map itself is a pointer aid. Every block is also a button in the "All blocks" list under the map (weaker blocks first), which selects the block, flies the map to it and opens the panel. The panel takes focus when chosen from the list and its charts have text descriptions. Layer choices are native radio buttons; the soil survey is a checkbox.
- **No cause without a reading:** blocks on the map come from the government plantation map and the satellite only. None has a farm sending weekly readings, so none shows a cause: the panel says "weaker than usual, cause not known" and "no cause is given". The one place a cause appears is the example farm, labelled SIMULATED in a banner, in the panel and in the legend.
- **Sources in the legend:** every layer shows its source and date in its own legend entry. The soil survey is drawn hatched, so it is never read as this season, and its survey date is stated as not given by the dataset. Block outlines say "downloaded in 2018".
- **Two tiers:** map (MapLibre, loaded when the section is near the screen) and picture (the same blocks as an SVG, with the same panel, list and layers). The picture tier is chosen by Lite mode, reduced motion, Save-Data, a slow connection, low device memory or few CPU cores, the same signals as the 3D journey; the reader can switch.
- **Motion:** the fly-in uses one easing curve, a short haze while moving, then a fade into a drawn palm pattern. Reduced motion and Lite jump straight to the block and skip the haze and the pattern. The 3D button only raises the terrain; it is off by default.
- **Not yet checked:** the dashboard strings in Hindi, Arabic and Urdu are drafts for a native speaker. The audio descriptions do not cover the dashboard yet.

## Citations

`/citations/` lists every source in APA 7th edition, grouped, each with what it is used for. Author lists and years were checked against the publisher or DOI record (Crossref, DataCite, the FAO pages). Sources whose author lists have not been checked are named as "not yet cited" instead of being guessed.

## Round 4 fixes (live audit, 13 Dec)

The page tab bar fades at the edge that still has tabs; Try a reading fits a 1440x900 screen down to the result; Ask Jamal is smaller, inset from the edge and folds to the mascot after scrolling (always the mascot on phones); Orion is quiet background art with no labels or tapping, away from the headline at every width from 641 px up (checked in all four languages).

## Farmer mission (proof page, `#mission`)

**Update, 17 December 2026.** The mission was redesigned; where the notes below differ, this paragraph is right. The story runs in six numbered steps at the top (alert, test, send, water, result, heat), the view buttons are small and at the bottom, and "3D farm" or "Illustrated" is chosen above the picture. 3D is the default except without a graphics chip, in Lite mode, with data saving or on a slow line. The phone in the picture is the same working phone as the bot demo: there is no second copy. axe finds no problems in English and Arabic at 390 and 1366 px. `scripts/check_weak_devices.py` replaces the older `dashboard_check.py`.


A six-step story: the stakes, at the pump, take the reading, the advice, set the pump, six weeks later.
Files: `site/assets/mission/{mission.js, mission.css, advise.js}`. Self-contained; strings under `ms` in the i18n files.

- **Works without WebGL or heavy motion.** The scene is an inline SVG drawing; every control is a real HTML control
  (radios, buttons, number input with a slider and +/- buttons, form submit on Enter). The drawing is `aria-hidden`
  inside one `role="img"` figure with a text description. The reader can also look around with named camera buttons
  (the neighbour's block, your block, the pump, the whole farm).
- **3D by default on capable devices, drawing as the fallback.** The mission's stage is the journey's own `scene.js`
  (same terrain, palms, well house, camera system) in `mission` mode, loaded when the mission comes near the screen; the
  drawing shows until it is ready. Same tier rules and the same saved choice (`jr-mode`, 30 days) as the journey, so
  there is one switch for both. On a capable device that has chosen the drawing, the way back is a primary button
  ("Play in 3D"), not a small link. Lite mode, reduced motion, Save-Data, 2G/3G, under 4 GB or 4 cores, no WebGL, or a
  failed load all keep the drawing. The canvas is `aria-hidden` inside the same `role="img"` figure; the four view
  buttons are the keyboard way to look around, and dragging the picture is an extra. Under reduced motion the scene
  only redraws when something changes.
- **Free roam, cold open, full screen (3D only, all optional).** "Walk around" lets the reader walk the farmer round the
  farm: arrow keys or W A S D (Q and E turn the view; Esc stops), an on-screen pad of four real buttons (mouse or
  touch), or "Tilt to steer" on a phone (iOS asks permission). Keys are captured only while walking is on and never
  while typing in a field. Walking is never required: every step works with the buttons alone, and "Go to the pump"
  puts the farmer back. The cold open (three farmers, three ways of watering, then yours) plays once, only when the
  picture is on screen, has a "Skip intro" button, ends on any interaction, and does not play under reduced motion.
  "Full screen" makes the mission fill the screen with the step card floating over the picture (element full screen
  where the browser has it, a CSS fallback on iPhone).
- **Terrain.** In the mission the farm sits in open desert (no soil cutaway; a low sand berm marks its edge). The
  journey keeps its soil cutaway on purpose: the root-zone chapters need it.
- **Keyboard / screen reader.** Focus moves to each step's heading; each step is announced in a polite live region
  ("Step 3 of 6: Take the reading"); the phone chat is a `role="log"`; the outcome has a text summary and a numbers
  table under "Show the numbers". Verified with a keyboard-only walk-through (Tab, arrows, Enter) and axe (no violations,
  4 languages, day and night).
- **Reduced motion / Lite mode.** Camera moves, the water flow, the typing pause and the week-by-week reveal are all
  instant; the final chart is shown at once.
- **Sound and vibration** are off by default and only play after the reader turns them on (button in the mission bar).
- **Advice is the engine's, not the story's.** `advise.js` is tested equal to `src/advisor/engine` on every reading
  from 0.1 to 20 mS/cm for all four irrigation methods (`tests/test_mission_parity.py`). The same test also covers the
  Try-a-reading copy in `app.js`, which it found drifting (basin/flood at 10 to 12 mS/cm said +5% instead of the +30% cap).
- **Simulated outcome.** The six weeks are generated for the story and labelled "Simulated" in the card and in the
  chart note; they use the dashboard's record shape (`{d, ndvi}`) so real series can replace them.
- Known gaps: strings in Hindi, Arabic and Urdu are drafts awaiting native review; no screen-reader test on a real device.

## Journey additions (proof page)

- Chapter 2 now draws the crops SCAD's Agricultural Statistics (2019 data) names for Al Dhafra: Rhodes grass,
  alfalfa, corn, cabbage, cucumber, tomato (plus the date palms). The card lists each with its tonnes and the source,
  and links to the Citations page. Other fruit trees are not drawn because the source gives area, not species.
- New "Farm blocks" layer on chapter 1 (3D only): outlines of the real MOCCAE palm blocks over the satellite picture,
  amber where the dashboard's weekly check says weaker than usual. Radio with its own legend and live announcement.


## Dashboard: the instrument (map, layer switcher, legend, block panel)

- **Dark, neutral chrome, scoped.** Only the dashboard's map and the controls around it (layer switcher, legend, block
  panel) use a dark "monitoring instrument" theme, in light and night mode alike, so the satellite picture and the status
  colours read clearly. The rest of the site keeps the warm editorial look. Axe: no violations (4 languages; block panel,
  example farm and a non-default layer open).
- **Layer switcher.** A labelled group ("Show on the map") of real radio buttons, one colour swatch per layer, and a
  plain-English line for the chosen layer that is also attached to each radio with `aria-describedby`. The soil survey is a
  checkbox with its own line. Swatches are decoration; every layer still has the words.
- **Plant vigour over time (block panel).** A line chart of NDVI for every clear picture since 2023, with the usual line
  for each season (the median of the same weeks, +/- 15 days, in the other baseline years) and the alert level (1.5 spreads
  below usual, the same rule the flag uses). The first run of two pictures in a row under it is marked, with a sentence
  ("First weaker than usual: ..."). No collapse date and no cause are ever drawn: the data does not give them. The chart is a
  `role="img"` with a text description; the numbers are in "See the numbers".
- **Message to the farm owner.** Shown only where one exists: the simulated example farm (labelled SIMULATED), using the
  same words the advisor sends. Real blocks have no readings, so they show the existing "no cause is given" line.
- **Parcels sooner.** Block outlines are heavier at the whole-area view, and the dots give way to shaped parcels from about
  zoom 11 instead of 12.5 to 14.

## Round 3–6 changes (14 Dec)

**Mission controls.** The row under the picture keeps the four views and "Walk around", plus a "More" button (`aria-expanded`, `aria-controls`) that opens "Go to the pump", "Tilt to steer" and the 2D/3D switch. Full screen is an icon button on the picture (its name is its `aria-label`, 40 px square). The drag and walking hints are chips on the picture, not extra lines under it. In full screen the step card can be collapsed with "Hide the step" (`aria-expanded`), so the farm is not covered while you walk.

**Acted-out reading (reworked in Round 13, below).** The reading step is four labelled beats, each with its own button; each act plays once, its words are in a polite live region (`.ms-act`), and with reduced motion or no 3D the beat just moves on. A ring at the pump marks where steps 2 and 5 happen (decoration only; the card says the same in words).

**View limits.** The mission lets you turn right round the pump (yaw ±2.4) and look from above; the journey keeps its narrower limit. Pixel ratio is capped at 1.5 (1 on the light tier).

**Dashboard data.** A block's z-score now uses `max(1.4826·MAD, floor)`, with a design floor per index (NDVI/NDMI 0.03, SI/NDRE 0.02), so a block that is nearly always steady cannot score −47 on a tiny wobble. The floors are listed in `site/dash/meta.json` (`rules.min_spread`) and explained in the dashboard's method note, in all four languages. Flags went from 19 to 10 as a result.

**Change layer.** The "Change since 2019" tiles were grown and saturated (`scripts/maps/enhance_change.py`; marked in `maps/liwa/meta.json`), and the grey base under them is darker and flatter, so the ribbon of changed palms stands out and does not rely on hue alone. The 3D texture and the still pictures were rebuilt to match.

**Home.** A second hero button (the farmer mission), a "who holds the hose" line, a strip of three numbers read from the dashboard's own data at build time (blocks, flagged at the last pass, date of the last clear pass) with its source and a link, and a before/after pair. No impact figure is claimed: there is none to cite yet. The first proof tab carries a "Start here" tag. The phone menu button is no longer hidden on the home page.

**Needs a person.** New strings in hi, ar and ur (the mission controls and acts, the home strip, before/after, "Start here") are machine-drafted and need a native-speaker read. Phone behaviour (tilt, the pad, full screen, frame rate) and the offline service worker still need to be checked on a real device.

## Round 7 changes (map and data)

- **Attribution.** The leftover "wording to confirm" note is gone from the Sentinel-2 credit. The wording follows the Copernicus licence form, "Contains modified Copernicus Sentinel data [year of acquisition]", with both acquisition years listed (2019 and 2026).
- **Area, checked.** The totals on the Real map are not a raw Web Mercator count: `build_liwa_map.py` multiplies each pixel by cos²(latitude) at the middle of the area (0.0003088 km², a 17.6 m pixel on the ground; a z13 pixel is 19.1 m at the equator). Over the 22.8–23.45°N extent the mean-latitude shortcut leaves under 0.5 % error. Block areas are measured in UTM 40N. Both are now stated in "Data and methods".
- **Dashboard panel.** The numbers table has a Score (z) column with a plain-words note, and the block panel says how much of the block the latest picture could see ("100 % of the block's pixels were clear"; a block needs 70 %). The vigour/moisture/brightness/chlorophyll legends say the scale is fixed, not stretched to the data. "Data and methods" (CRS, resolution, resampling, outline source and its limits) is in the glance panel.
- **Change since 2019, per block.** `scripts/maps/zonal_change.py` counts, inside each of the 132 outlines, the pixels that lost or gained green cover by the same rules as the map, and writes `chg`, `chg_loss`, `chg_gain` into `site/dash/blocks.json` (and `change` into `meta.json`). It reads the cached composites, needs no network, and must be re-run after `build_dashboard.py` rewrites those files. The dashboard has it as a layer (orange = less green, blue = greener, grey = little change) and in each block's numbers.
- **Compass.** The dashboard map now has a compass that turns it back to north (the map can rotate in 3D and by gesture). The Real map has rotate and reset-view buttons.
- **Do the weak blocks cluster?** Checked, not claimed: the mean nearest-neighbour distance between the 10 flagged blocks is 9.2 km against 10.6 km for 10 random blocks, and 32 % of random draws are as clustered or more. They are spread along the whole crescent (x from 25 km to 101 km of a 108 km extent). No spatial pattern is stated anywhere on the site.

## Round 8–11 changes (map implementation, analysis, mission)

- **Global basemap, no zoom lock.** The dashboard map has a world satellite basemap under the project's own tiles (Sentinel-2 cloudless 2023 by EOX; licence CC BY-NC-SA 4.0 for the 2023 edition, fine for this non-commercial project, to be re-checked before any commercial use). `minZoom` went from 8 to 5 and panning is bounded to 3° around the study area. The project's tiles draw over the basemap inside the study box, which is outlined with a thin dashed line so the edge reads as deliberate. Offline, the basemap is blank but the project's own tiles still draw.
- **Relief and 3D.** A hillshade layer from the height data is always on. The 3D toggle stays a secondary button: it raises terrain by ×3, tilts to 62°, adds sky and fog, and keeps the camera inside the box the height data covers (outside it the ground would drop to sea level). It is not a headline feature.
- **Grouped controls.** Layers are grouped (Status / Satellite readings / Compare and reference) and the camera buttons sit in their own "How to look" group.
- **Legend.** Each continuous legend has a tick for the middle block ("Middle block: 0.29") so the scale has a real anchor.
- **Time slider.** The plant-vigour layer can show any of the 12 picture dates where nearly every block was clear (`site/dash/region.json`).
- **Compare with 2019.** Two maps on one camera, the 2019 one clipped by a slider. 2019 plant-cover tiles come from `scripts/maps/then_tiles.py` (same colours and threshold as the "now" tiles).
- **Analysis section.** Four charts over all blocks, each with a text alternative: blocks at or under the alert level by picture date (with a table), a histogram of the latest scores, a three-block NDVI comparison, and green area per full-coverage day (with the days that were left out). `scripts/maps/build_region.py` writes `region.json` from the per-block files; run it after `build_dashboard.py`, then `zonal_change.py`.
- **A data fault found and fixed.** 90 block-date NDVI means (11 blocks) were above 1 or below −1, which is impossible: a few pixels with negative reflectance after the L2A offset pulled the mean of per-pixel ratios out of range. The pipeline now leaves non-positive reflectance out of the means, and any block average outside the physical range of its index is dropped (`qa()` in `build_dashboard.py`; 95 values in all). Four blocks lost their only usable NDVI and now show "not enough data". The flagged count is unchanged (10 of 132). This is stated in "How this is worked out".
- **A whole-region dip, explained.** On 22 Oct 2026 the median NDVI of all blocks halved and recovered five days later (87 of 124 blocks scored "weak" that day). That is haze or an imaging fault, not the plants; it is the reason a flag needs two pictures in a row, and the Analysis section says so when the data shows such a dip.
- **Print a block's report.** The block panel has a print button; the print stylesheet hides everything else, opens the numbers and prints the block's outline, numbers and charts on one page.
- **Offline for the map.** The service worker keeps the map library, the overview tiles (zoom 8–11) and the region file at install, and every other map tile or block file the first time it is used. That cache is renamed only when the map data is rebuilt.
- **Pipeline tests.** `tests/test_dash_data.py`: every outline is a valid polygon in the study area; stated hectares match an independent geodesic area (3 % or 0.15 ha); every index value is physically possible; scores are finite; the change numbers add up; the tile pyramid has no gaps for all five layers; `region.json` agrees with itself.
- **Mission.** The game takes about three quarters of a wide screen (918 × 461 px at 1366 wide, was 585 × 294). Pressing Start now holds on the pump for about four seconds with water running before the six weeks begin. The copy is cut to one line a beat; the advisor's reply is the band and one number, with the rule's full words under "Why?". A UAE flag flies on a pole by the well house.

## Round 12 changes (imagery, farm count, Hindi)

- **High-resolution imagery.** The dashboard map's picture is now Esri World Imagery (Maxar and others, usable to zoom 17 over Liwa; individual plots are visible). Sentinel-2 stays the source of every colour and number, and a "Sentinel-2 imagery" button switches the picture to it. The legend says the background picture is on various dates. **Esri's terms for this public tile service were not confirmed as free for a general (non-Esri) app**; attribution is shown, but read the World Imagery terms before the project is used commercially.
- **No denser official farm map found.** A search found only a 2010 point layer of commercial farms (not polygons) and academic-only 2005–2015 emirate totals; ADAFSA's open data is tabular. A current polygon set, if one exists, has to be requested from ADAFSA or the Abu Dhabi Geoportal.
- **Estimated farm patches (labelled, separate).** `scripts/maps/estimate_farms.py` marks vegetated land (SAVI ≥ 0.15, gaps closed) that is not on a MOCCAE block, at least 3 ha and 60 m wide: 422 patches, plus 33 "areas" over 100 ha, which are several farms run together. They draw as thin dashed white outlines with no status colour, are listed in the legend as estimates, say so on click, and have no readings. They are a layer you can switch off, never counted in "10 of 132", and a test checks that they carry nothing but an id, size and kind and do not overlap official blocks. Re-run after `build_dashboard.py`.
- **Hindi.** (Reversed 15 Dec 2026 by the owner's terminology rule: technical nouns use the English word in the local script, so every उपग्रह is now सैटेलाइट; the same rule applies to new Hindi and Arabic technical words.) the hero reads "अपना पानी जानें। अपने खजूर के पेड़ बचाएँ।"; Hindi now carries a review banner like Arabic and Urdu, worded as a draft awaiting native review.
- **Mission flag.** The UAE flag pole is taller (9.5 m pole, 3.2 × 1.6 m flag) and stands in front of the well house; it shows clearly in the whole-farm view, not from the close pump view.

## Round 13 changes (camera, reading sequence, fence, camels)

- **The free-look camera can no longer go under the ground (or into things).** In the walk view, the +0.55 pitch swung the camera under the sand (about 0.9 m, by calculation; seen as the broken view); the ground is one-sided, so it vanished and a boulder's underside showed against the bare sky. `keepCameraAboveGround()` in `journey-scene.js` now runs every frame: it keeps the camera inside the ground's footprint, pushes it out of trees, buildings and the pump, and lifts it to 1.1 m (mission) or 0.8 m (journey, behind the cut) above the highest sand within 1.5 m. Mission pitch is also limited to −0.3…0.42. The mission's sand now has a far "apron" (a coarse ring of the same dunes out to 800 m) so a low camera never sees the edge of the ground. Checked at night, full screen, walking to the east edge of the farm with extreme pitch and yaw: the camera was never below 1.1 m of clearance (measured with `camState()`); the journey's free-look was sampled the same way over six points of the route and six orbit extremes with no sample under its clearance. A first-person camera (below) is exempt, by design.
- **The reading is four beats, each a labelled button** (a numbered list shows where you are, `aria-current="step"`): *Take the reading* (the farmer dips a handheld meter into a water drum by the pump; its display then shows the number, and the same number is in the card), *Pick up the phone* (meter away, phone out of a pocket and up), *Open WhatsApp* (home screen; the button, or the icon on the phone), *Send the number* (type it in the chat). The farmer's arms are posed by a two-bone reach so the hands really are on the meter and the phone. Then the camera moves from the phone (first person: the farmer's head is hidden) to the farmer's own look at the pump, where a **timer display on the control box** shows the minutes; the "−/+" in the card sets it, "Start the pump" runs it (counting down at demo speed).
- **The phone fits.** The phone is phone-shaped (9:18), sized in `em` of its own height, and shows the newest messages that fit; nothing scrolls inside it. In full screen it stands at the side of the picture, whole (the 3D phone in the farmer's hand shows the same screen); on a narrow screen it sits in the sheet at 148 × 296 px or larger. The method choice is four chips; the number box rejects anything outside 0.1–20 with a spoken message (`role="alert"`). axe: no violations over 84 views (4 languages, day and night, 390 and 1366 px wide, every beat).
- **Fence.** The sand-berm "boulders" are gone. The farm is fenced with woven palm-frond panels (areesh) on posts, on the same outline, open at the east gate by the pump; the walker cannot cross it except at the gate.
- **Camels.** Two-tone coat, thicker legs with knees and hooves, a proper neck and head, a woven saddle blanket on the leader, a lift of self-light so a camel against the sun is shaded and not a black cut-out, and a gait with the knees folding and the body bobbing. One camel builder serves both the mission and the home page's journey.
- **Not testable from here:** a real phone (touch, battery, thermal throttling) and the offline service worker on a device. The camera and sequence were run in desktop Chrome with software rendering (about 4 fps), so the timing of the acts is seen slower than on a real GPU.


## Round 14 changes (basins, drippers, ghaf, flag, light)

- The mission's 3D start error reported in audit rounds 16 and 18 ("Cannot access 'ma' before initialization") came from a half-built bundle served between 20:56 and 21:53 on 14 Dec, before the round 13 commit. The committed build starts the 3D mission with no error, both by default and from "Play in 3D" after a saved choice of the drawing.
- Every palm stands in a basin: a raised rim of dug sand around a damp floor. Two inline drippers sit on the drip line, one on each side of the trunk, each with a wet patch.
- The windbreak is now ghaf: a leaning trunk, a few spreading limbs, and a wide, flat-bottomed crown of see-through feathery leaves.
- The UAE flag is cloth: waves run from the pole to the free end and grow along the way, and the folds are lit.
- The day sun is lower, about 19 degrees instead of 26, and a little warmer, so shadows are longer. No new post-processing was added, so the frame rate is unchanged.
- The journey's still pictures, which are its 2D fallback, were re-rendered so they show the same farm.
- None of these is a control or a text change. The page layout, focus order and labels are unchanged, and axe is still clean on 84 mission views.

## Judge-device check (15 Dec 2026, Priority 10)

- **Breakpoints.** 375, 414, 430, 768, 834, 1366 and 1920 px, on all 10 pages in all 4 languages (280 page views). No page scrolls sideways and no element sits off-screen. The only controls under 24 px are radios and checkboxes, whose labels are 44 px or taller and are the real tap area, and inline links inside sentences. Both are allowed by WCAG 2.5.8.
- **Slow hardware and networks** (Chrome DevTools throttling: 6× slower CPU, 400 ms latency, 500 kbit/s):
  - Homepage: the headline shows at about 2 s and the page completes at about 8 s.
  - Dashboard: the connection test picks the light picture view, which shows all 132 blocks at about 9 s.
  - Mission, slow network: it starts with the drawing, which is playable at once. After "Play in 3D", the 3D farm is ready in about 33 s.
  - Mission, slow CPU on a good network: 3D is ready in about 14 s.
  - While 3D loads, the spinner now has words ("Loading the 3D farm. You can keep playing with the drawing."), which are also announced to screen readers. "Use the drawing instead" stays visible the whole time.
- **Every link.** 2,724 internal links and #anchors in the built site all resolve. The full six-step mission (phone and desktop, in 3D), the usability tasks (48 of 48) and `dashboard_check.py` all pass.
- **axe.** Every page passes in all 4 languages, light and dark, at 390 and 1366 px. The mission passes in 84 views. No violations.
- **Keyboard.** I tabbed through every page in English and Arabic, at phone and desktop sizes. Every control is reachable and shows a focus ring. The audio players had no ring, because their buttons live in the player's shadow DOM; fixed. On a phone, the block shapes in the picture map are mouse- and touch-only, but the "All blocks" list below the map is the keyboard route to every block.
- **Screen reader (checked through the accessibility tree, not a live VoiceOver or NVDA session).**
  - Headings form a clean outline on the homepage, the mission and the dashboard, and no control is unnamed.
  - The homepage preview link now says its action ("Play the farmer mission") before the picture description.
- **Not done here.** A real phone, a live VoiceOver or NVDA session, and the offline service worker on a real device. These still need a person with the device.

## Device and accessibility pass (17 Dec 2026)

- **Sizes checked by eye and by script:** 320, 390, 844 (phone held sideways), 768, 1024, 1180, 1366, 1920 and 2560 px wide, in English; 320, 768 and 1366 px in Arabic, Hindi and Urdu. No sideways scrolling, nothing cut off.
- **Text size:** all type is in `rem`, so it follows the reader's own browser setting. Checked at 200 % text and with the WCAG text-spacing values.
- **axe-core 4.14** (WCAG 2.0 to 2.2 A and AA, plus best practice) on all 7 pages in English by day and Arabic by night, at 1366 and 390 px, and with a field, the chat and the search open: no violations. axe cannot judge text over pictures and gradients; `scripts/audit_site.py` measures the hero text separately.
- **Keyboard:** every stop on every page has a name and a visible ring, and an item that gets the focus is never hidden under the fixed bar.
- **The farm list on phones** is laid out as cards; table roles are written out, so a screen reader still reads it as a table with its headings.
- **The simple 2D map** takes arrow keys, + and -, and the same list, search and panel as the full map. The map picture itself is not readable by a screen reader; the list and the panel carry the same facts.
- **High-contrast modes:** `forced-colors` keeps outlines and selected states; `prefers-contrast: more` uses solid text colours.
- **Not done:** no test yet by a person who uses a screen reader every day, and no test on physical low-cost devices (slow processor, slow line and missing graphics were simulated in Chrome).

## The journey from space (December 2026)

- The text never lies over the picture: it has its own column from 1000 px, and its own space below the picture on narrower screens.
- The view stands still while a card is being read, and moves only between cards.
- Each card makes one point in at most three short sentences, with the number first. The crop list and the map layer choices were taken out: the map below and the dashboard have them.
- The turn buttons appear only at the drawing (stops 5 and 6), where turning does something. Left and right arrow keys do the same.
- Still pictures (Lite mode, reduced motion, weak devices) tell the same six steps with the same words.
