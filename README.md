# Liwa Palm Water Advisor

A WhatsApp advisor for date palm farms in Liwa, Abu Dhabi. Each week a farm worker tests the irrigation water with a handheld EC meter and sends the number to the bot. The bot replies with **one** action in English, Hindi or Arabic: water longer, water less, or check a block that looks weak.

The advice combines three inputs:
- the confirmed water salinity reading, banded with FAO Paper 29 date palm tolerances
- the weather forecast (Open-Meteo ET0 × FAO-56 date palm Kc)
- palm stress per block from Sentinel-2 SAVI compared with the block's own past years

**What it does not do:** it does not measure soil salinity from space. Satellite data shows only how the palms look.

Built for Tatweer Edition 2, Track 1. The full brief is in [BUILD_SPEC.md](BUILD_SPEC.md).

## Status

Setup only. See the build order checklist in [BUILD_SPEC.md](BUILD_SPEC.md#10-build-order-checklist).

## Setup

Requires Python 3.11+.

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env        # then fill in values
```

Earth Engine (non-commercial Google Cloud project):

```bash
earthengine authenticate
# then set EE_PROJECT in .env
```

## Website

Live at https://vegamorningstar.github.io/liwa-palm-advisor/ in English, Hindi (`/hi/`) and Arabic (`/ar/`).

All page text lives in `site/i18n/{en,hi,ar}.json`; the layout is `scripts/site_template.html`. After editing either, rebuild:

```bash
python3 scripts/build_site.py      # fails if a language is missing a string
python3 -m http.server -d site 8765  # preview at http://127.0.0.1:8765
```

The Pages workflow also runs the build on every push.

The site is a PWA: it can be installed to a phone's home screen and works offline after the first visit. The build also writes the three manifests (`site/manifest-*.webmanifest`) and the service worker (`site/sw.js`).

## Privacy

There is no personal data in this repo. Farms use anonymised IDs (`farm_01`, `block_01a`). Real farm polygons live in `data/farms.geojson`, which is git-ignored. Phone numbers are stored only as salted hashes.

## Credits

Sentinel-2: Copernicus. Landsat imagery courtesy of the U.S. Geological Survey. Weather from Open-Meteo (CC BY 4.0). FAO Irrigation and Drainage Papers 29 and 56. Soil salinity background layer: Environment Agency – Abu Dhabi. Full list in `site/data.html` (to come).

## Licence

MIT. See [LICENSE](LICENSE).
