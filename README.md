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
- Website and farm dashboard: 132 mapped palm blocks, each compared with its own past.

- Satellite alerts: a farm linked to dashboard blocks (`scripts/add_farm.py --blocks`) is told when one looks weaker than usual. `python -m advisor.jobs.alerts` previews; `--send` sends.

Not done yet: the alert job is not scheduled, the alert has not been sent over live WhatsApp, and there is no long-history backtest.

## Setup

Requires Python 3.11+.

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env        # then fill in values
```

## Website

Live at https://vegamorningstar.github.io/liwa-palm-advisor/ in English, Hindi (`/hi/`), Arabic (`/ar/`) and Urdu (`/ur/`). The Hindi, Arabic and Urdu text are drafts until checked by native speakers.

The site has a home page and seven door pages (farm workers, farm owners, how the bot works, the proof, partners, build status, glossary), each in all four languages. All page text lives in `site/i18n/{en,hi,ar,ur}.json`. The shared frame (top bar, search, footer) is `scripts/site/base.html`, each page body is in `scripts/site/pages/`, and the drawings (palms, camels, houbara bustards, a falcon, the night sky with Orion, a flying carpet) are made by `scripts/site_art.py`. After editing any of them, rebuild:

```bash
python3 scripts/build_site.py      # fails if a language is missing a string
python3 -m http.server -d site 8765  # preview at http://127.0.0.1:8765
```

The Pages workflow also runs the build on every push.

A local build also writes `review/` (git-ignored): one page per language with every bot and website sentence beside the English, to send to a native speaker for checking.

Link-preview images (Open Graph / Twitter, `site/assets/og/og-*.png`) are made from the same JSON text. To regenerate them after changing the title or tagline, serve the site as above, install Playwright anywhere (`npm i playwright`), and run `NODE_PATH=<that folder>/node_modules node scripts/make_og_images.cjs`.

The site has a light theme (the default) and a night theme, switched with the moon button; Lite mode turns off moving pictures and 3D. Search (the magnifier, or `/`) covers all four languages. Technical words, units and short forms have a dotted line: tapping one opens its meaning beside it, with a link to the glossary. The terms live in `gl.terms` in `site/i18n/*.json`, and `tests/test_glossary.py` fails if a short form or unit has no entry.

The proof page has a scroll-driven 3D journey (three.js r187, loaded only when needed): real Sentinel-2 pictures on real Copernicus heights, then a drawn farm, then a cut through the soil under one palm (the FAO-29 root-zone model). Scroll, the 1–4 buttons, the arrow keys or dragging move it. Without WebGL, in Lite mode, with reduced motion or on request it shows still pictures instead, and the root-zone controls still work. Rebuild the 3D bundle with `scripts/3d/build.sh` (needs esbuild and three.js from npm, outside the repo); the real-data files come from `scripts/maps/build_journey.py`.

Urdu uses the Noto Nastaliq Urdu font, self-hosted in `site/assets/fonts/` under the SIL Open Font License (`OFL.txt` alongside it).

Every published figure on the page links to its source. Thresholds that do not come from FAO (10+ days without a reading, 42 °C, ±15% weekly change, the −1.5/−1.0 stress flag and the +30% cap) are labelled on the page as starting settings, tuned during the pilot.

The site is a PWA: it can be installed to a phone's home screen and works offline after the first visit. The build also writes the four manifests (`site/manifest-*.webmanifest`) and the service worker (`site/sw.js`).

### Website audit

`scripts/audit_site.py` opens the built site in Chrome (Python Playwright, in the `dev` extras): every page, in English, Hindi, Arabic and Urdu, in the light and night themes, at five screen sizes (360x640 to 1920x1080). It fails if the problem animation, the map or the WhatsApp demo does not fit on one screen below the header, if a page scrolls sideways, on console errors, links to a missing part of a page, external links that do not answer 200, text still faded 400 ms after it comes into view, text contrast below WCAG AA, or buttons and controls smaller than 44 x 44 px. It saves a screenshot of the top of each page to `docs/screenshots/`.

`scripts/usability_test.py` checks the tasks in [docs/USABILITY_TASKS.md](docs/USABILITY_TASKS.md): each one, from the home page on a phone, in 3 taps or fewer, in every language. Accessibility notes: [docs/ACCESSIBILITY.md](docs/ACCESSIBILITY.md).

```bash
pip install -e ".[dev]"   # needs Google Chrome installed
python scripts/build_site.py
python scripts/audit_site.py              # serves site/ itself
python scripts/usability_test.py
python scripts/audit_site.py --base https://vegamorningstar.github.io/liwa-palm-advisor/
```

## Privacy

There is no personal data in this repo. Farms use anonymised IDs (`farm_01`, `block_01a`). Real farm polygons live in `data/farms.geojson`, which is git-ignored. Phone numbers are stored only as salted hashes.

## Credits

Sentinel-2: Copernicus. Landsat imagery courtesy of the U.S. Geological Survey. Weather from Open-Meteo (CC BY 4.0). FAO Irrigation and Drainage Papers 29 and 56. Soil salinity background layer: Environment Agency – Abu Dhabi. Full list in `site/data.html` (to come).

## Licence and copyright

© 2026 Rahul (VegaMorningstar). Open source under the MIT licence; the copyright stays with the author. See [LICENSE](LICENSE).
