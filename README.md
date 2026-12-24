# Liwa Palm Water Advisor

A WhatsApp advisor for date palm farms in Liwa, Abu Dhabi. Each week a farm worker tests the irrigation water with a handheld EC meter and sends the number to the bot. The bot replies with **one** action in the worker's language: water longer, water less, or check a block that looks weak.

The advice combines three inputs:
- the confirmed water salinity reading, banded with FAO Paper 29 date palm tolerances
- the weather forecast (Open-Meteo ET0 × FAO-56 date palm Kc)
- palm stress per block from Sentinel-2 SAVI compared with the block's own past years

**What it does not do:** it does not measure soil salinity from space. Satellite data shows only how the palms look.

Built for Tatweer Edition 2, Track 1. The full brief is in [BUILD_SPEC.md](BUILD_SPEC.md).

## Status

Working test version:

- WhatsApp bot: join, consent, a unit-aware water reading and one action, with voice notes, in 11 languages (English, Hindi, Arabic, Urdu, Bengali, Pashto, Malayalam, Nepali, Tamil, Telugu, Tagalog). Translations are drafts until native speakers check them.
- Farm watch (the dashboard): 7,131 fields, 19,200 hectares, ten years of Sentinel-2 plus Landsat surface heat. 6,508 fields are compared with their own past, with a one-year risk and a published backtest; 623 are planted too thinly to judge and are only shown. A field is what the satellite can tell apart, not a legal farm boundary.
- Farm report: tap a field (or several, as one farm) on the map for its ten-year record, change against its own past and its neighbours, which side is weak, heat, live weather, water need and what to check first. It can be printed, shared as a link, saved as data, or turned into WhatsApp alerts. Code: `site/assets/dash/report.js`.
- Draw my boundary: a farmer taps the corners of the farm on a 30 cm aerial photo (its date is shown) and can switch to the newest Sentinel-2 picture. Area, ten years of green and the map inside the farm are then worked out again inside that line, in the browser. The line stays on the device until it is sent on WhatsApp; the bot checks it, stores it with the farm, and `python -m advisor.boundary` exports all of them. Code: `site/assets/dash/draw.js`, `src/advisor/boundary.py`, data: `scripts/farmwatch/latest.py`.

- One bot, two jobs, chosen when joining: watering advice, or watering advice and farm alerts. A field is linked by tapping its WhatsApp button on the map (`FIELD f0123`) or with `scripts/add_farm.py --blocks`. `ALERTS` shows the satellite check and switches alerts on or off. `python -m advisor.jobs.alerts` previews; `--send` sends.
- Nobody gets stuck: without a join code, one tap opens a private demo farm (`DEMO1`) with a guided try-out. Every piece of advice has a **Why?** button that shows the salt band, the week's water need and the source. **My farm** shows the last readings and whether the water is getting saltier.
- `python -m advisor.jobs.weekly` previews the weekly "time to test your water" reminder; `--send` sends it. When the next reading arrives, the bot asks whether last week's advice was tried and stores the answer with that advice.
- `python -m advisor.jobs.voices` makes the common voice notes ahead of time, so Listen answers at once. Run it after changing any bot text. `tests/test_tour.py` taps every button the bot offers, in all 11 languages.
- Weather warnings for people who switched alerts on: dangerous heat for sheep, goats and camels (only for farms that keep them), extreme heat and possible rain, up to two days ahead. Wind is shown on the map but never sent, because the forecast was not reliable enough. `python -m advisor.jobs.weather_alerts` previews; `--send` sends. Limits and sources: `data/fao_constants.yaml`. How good the forecast was: `python scripts/farmwatch/weather_check.py` compares it with five real weather stations and works out how Liwa differs, from the readings its air base sent until 2022.
- Pests: workers can report red palm weevil signs with words or a photo, get a reminder to inspect, and are warned if the FAO desert locust bulletin raises the level for the region. A photo is stored as a report for a person to look at; nothing diagnoses it automatically.
- `python scripts/demo_parity.py` plays one conversation through the real bot and the website's phone in all 11 languages and fails if any reply differs.

Tested by 8 farmers on a working farm in Abu Dhabi on 18 December 2026, and that farm is now working with us towards a partnership (agreements being drafted): [docs/FIELD_TEST.md](docs/FIELD_TEST.md). Next step: Al Dhafra, with demos for farmers, outreach to farm owners and partnerships. AI tools used: [AI_TOOLS.md](AI_TOOLS.md).

Not done yet: the alert job is not scheduled, no automatic alert has been sent over live WhatsApp, and nobody has checked the satellite result on the ground.

## Setup

Requires Python 3.11+.

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env        # then fill in values
```

## Run the bot

Without a WhatsApp account, try it in the browser at http://127.0.0.1:8010/sim:

```bash
PYTHONPATH=src python -m uvicorn advisor.bot.app:app --port 8010
```

On real WhatsApp: put the Meta keys in `.env`, install `ffmpeg` (voice notes) and put `cloudflared` in `.cache/tools/`. Then:

```bash
python -m advisor.jobs.voices     # once: makes the common voice notes
python scripts/live.py --check    # looks only, changes nothing
python scripts/live.py            # starts the bot and tells Meta its address
```

## Website

Live at https://vegamorningstar.github.io/liwa-palm-advisor/ in English, Hindi (`/hi/`), Arabic (`/ar/`) and Urdu (`/ur/`). The Hindi, Arabic and Urdu text are drafts until checked by native speakers.

**MVP & Proof** (`mvp/`) is the page to open first: the farm film, then the bot in 11 languages, the training game, drawing a farm and the live dashboard, all to test on one page. Pieces that stand on two pages live in `scripts/site/parts/` and are written once.

The Impact page (`partners/`, texts under `imp` in the i18n files) states the problem, shows the journey from space to the roots, and the effects on farms, animals and the environment. The Community page (`community/`) has the training game, the farm workers, the shared record, partner farms and who runs it. Short points open into detail, and every outside number links to its entry on the sources page. Change a number only together with its source; effects found by other studies are never written as results of this project.

The site has eight pages (home, MVP & Proof, use the bot, how it works, dashboard, impact, community, sources), each in all four languages. Old addresses lead to the new ones. All page text lives in `site/i18n/{en,hi,ar,ur}.json`. The shared frame (top bar, search, footer) is `scripts/site/base.html`, each page body is in `scripts/site/pages/`, and the drawings (palms, camels, houbara bustards, a falcon, the night sky with Orion, a flying carpet) are made by `scripts/site_art.py`. After editing any of them, rebuild:

```bash
python3 scripts/build_site.py      # fails if a language is missing a string
python3 -m http.server -d site 8765  # preview at http://127.0.0.1:8765
```

The Pages workflow also runs the build on every push.

A local build also writes `review/` (git-ignored): one page per language with every bot and website sentence beside the English, to send to a native speaker for checking.

Link-preview images (Open Graph / Twitter, `site/assets/og/og-*.png`) are made from the same JSON text. To regenerate them after changing the title or tagline, serve the site as above, install Playwright anywhere (`npm i playwright`), and run `NODE_PATH=<that folder>/node_modules node scripts/make_og_images.cjs`.

Every page is laid out for phones (from 320 px), tablets, laptops and monitors (text and columns grow above 1600 px). On a weak computer the site changes by itself: Lite mode on two cores, 2 GB of memory, a 2G line or a page that cannot keep up; still pictures instead of 3D, and a 2D canvas map (`site/assets/dash/flat.js`) instead of the WebGL one, also after a graphics-driver crash. `python scripts/check_weak_devices.py` plays those cases.

The site has a light theme (the default) and a night theme, switched with the moon button; Lite mode turns off moving pictures and 3D. Search (the magnifier, or `/`) covers all four languages. Technical words, units and short forms have a dotted line: tapping one opens its meaning beside it, with a link to the glossary. The terms live in `gl.terms` in `site/i18n/*.json`, and `tests/test_glossary.py` fails if a short form or unit has no entry.

The Impact page has a scroll-driven journey, "From space to the roots": Earth (NASA), the UAE and Al Dhafra, Liwa with every mapped field, one real field, then a drawn farm and a cut through the soil under two palms (the FAO-29 root-zone model). The real part is `scripts/3d/earth.js` (a small WebGL globe) and `scripts/3d/ground.js` (a MapLibre map whose camera follows the scroll; its pictures load from Esri World Imagery, with the site's own Sentinel-2 pictures under them). The drawing is `journey-scene.js` (three.js r187). The text has its own column, or its own space below the picture on phones, and never covers the picture. Scroll, the 1–6 buttons or the arrow keys move it. Without WebGL, in Lite mode, with reduced motion or on request it shows still pictures instead, and the root-zone controls still work. Rebuild with `scripts/3d/build.sh` (needs esbuild and three.js from npm, outside the repo); globe pictures, outlines and field points come from `scripts/3d/earth_assets.py`.

Urdu uses the Noto Nastaliq Urdu font, self-hosted in `site/assets/fonts/` under the SIL Open Font License (`OFL.txt` alongside it).

Every published figure on the page links to its source. Thresholds that do not come from FAO (10+ days without a reading, 42 °C, ±15% weekly change, the −2.0/−1.0 stress flag and the +30% cap) are labelled on the page as starting settings, tuned during the pilot.

The site is a PWA: it can be installed to a phone's home screen and works offline after the first visit. The build also writes the four manifests (`site/manifest-*.webmanifest`) and the service worker (`site/sw.js`).

### Farm watch (satellite analysis)
`scripts/farmwatch/` builds everything in `site/dash/` from free data, without an account. Run in order, from the repo root:

```
python scripts/farmwatch/cube.py scenes      # choose the clearest Sentinel-2 scenes since 2017
python scripts/farmwatch/cube.py winters     # one clear mosaic per year
python scripts/farmwatch/cube.py pixels      # the pixel time series (add 0/4, 1/4 ... to share the work)
python scripts/farmwatch/embed.py            # palm land and plot edges at 10 m (AlphaEarth, about 14 GB; needs pip install -e ".[map]")
python scripts/farmwatch/fields.py           # trace every field that was green in any year
python scripts/farmwatch/context.py          # buildings, roads, land use and places around them (Overture Maps, OpenStreetMap)
python scripts/farmwatch/green10.py          # where anything grew in six winters since 2017, at 10 m
python scripts/farmwatch/observe.py          # quality control against bare sand, one value per field and date
python scripts/farmwatch/analyse.py          # status, trend, risk, backtest
python scripts/farmwatch/publish.py          # write site/dash/
python scripts/farmwatch/refine.py --apply   # clean outlines: no overlaps, roads and non-farm buildings out, farm buildings whole
python scripts/farmwatch/latest.py           # the newest picture and the ten-year squares for "Draw my boundary"
python scripts/farmwatch/real_map.py         # redraw the 2019/now layers of the proof page
```

Why bare sand: since 2022 Sentinel-2 files carry an offset of 0.1. The archive has already removed it from most scenes, but every file still says to subtract it. Of 186 scenes used here, 150 were labelled wrongly. Dunes do not change, so their brightness shows which scenes still carry it. `scripts/maps/` holds the first version of the analysis, which did subtract it twice; its outputs have been replaced.

### Website audit

`scripts/audit_site.py` opens the built site in Chrome (Python Playwright, in the `dev` extras): every page, in English, Hindi, Arabic and Urdu, in the light and night themes, at five screen sizes (360x640 to 1920x1080). It fails if the problem animation, the map or the WhatsApp demo does not fit on one screen below the header, if a page scrolls sideways, on console errors, links to a missing part of a page, external links that do not answer 200, text still faded 400 ms after it comes into view, text contrast below WCAG AA, or buttons and controls smaller than 44 x 44 px. It saves a screenshot of the top of each page to `docs/screenshots/`.

`scripts/check_overlaps.py` widens every page from 320 to 1920 px, at normal and 130 % text size, and fails if any text is covered, cut off or off screen.

`scripts/usability_test.py` checks the tasks in [docs/USABILITY_TASKS.md](docs/USABILITY_TASKS.md): each one, from the home page on a phone, in 3 taps or fewer, in every language. Accessibility notes: [docs/ACCESSIBILITY.md](docs/ACCESSIBILITY.md).

```bash
pip install -e ".[dev]"   # needs Google Chrome installed
python scripts/build_site.py
python scripts/audit_site.py              # serves site/ itself
python scripts/usability_test.py
python scripts/audit_site.py --base https://vegamorningstar.github.io/liwa-palm-advisor/
```

## Privacy

There is no personal data in this repo. Farms use anonymised IDs (`farm_01`, `block_01a`). Real farm polygons live in `data/farms.geojson`, which is git-ignored. The bot's records use a salted hash instead of the phone number. The number itself is kept only in a separate table in the bot's private database (git-ignored, never exported), because the bot needs it to reply; sending STOP deletes it.

## Credits

Sentinel-2: Copernicus. Landsat imagery courtesy of the U.S. Geological Survey. The AlphaEarth Foundations Satellite Embedding dataset is produced by Google and Google DeepMind (CC BY 4.0). Weather from Open-Meteo (CC BY 4.0). Station readings: NOAA GHCNh. FAO Irrigation and Drainage Papers 29 and 56. Soil salinity background layer: Environment Agency – Abu Dhabi. Full list in `site/data.html` (to come).

## Licence and copyright

© 2026 Rahul (VegaMorningstar). Open source under the MIT licence; the copyright stays with the author. See [LICENSE](LICENSE).
