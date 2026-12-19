# AI tools used

Every AI tool used in this project and what it was used for. Last updated 19 December 2026.

## Who did what

The project lead, VegaMorningstar, chose the problem and the idea, set the features and the design direction, reviewed the results, ran the bot on real phones and tested it with people, including a visit to a working date palm farm on 18 December 2026.

Claude Code was used as a coding assistant, working from those instructions. It also wrote first drafts of text that ships with the code, listed below.

## Tools

| Tool | Level | Used for | Dates |
|---|---|---|---|
| Claude Code (Anthropic) | Code: bot | Writing and debugging the WhatsApp bot, unit conversion, the advice engine, alerts, the database and the live runner (`src/advisor/`, `scripts/live.py`) | 6–18 Dec |
| Claude Code (Anthropic) | Code: satellite and weather data | Scripts that process Sentinel-2, Landsat and weather data, the field map and the backtest (`scripts/farmwatch/`, `scripts/maps/`) | 11–18 Dec |
| Claude Code (Anthropic) | Code: website | HTML, CSS, JavaScript, drawings and 3D scenes made in code, the site build and the deploy workflow (`site/`, `scripts/`) | 10–18 Dec |
| Claude Code (Anthropic) | Code: tests and checks | Automated tests, accessibility, layout and slow-phone checks, security fixes (`tests/`, `scripts/`) | 6–18 Dec |
| Claude Code (Anthropic) | Text that ships with the code | First drafts of website and bot wording, translations, glossary entries and documentation; help finding and checking published sources | 6–19 Dec |
| edge-tts (Microsoft neural voices) | Audio | The bot's voice notes (`src/advisor/bot/voice.py`) and the website's audio descriptions (`scripts/audio_desc.py`), spoken from the project's own text | 13–18 Dec |

## What AI does not do

- **The advice is not written by AI.** The bot has no language model. Each watering action comes from fixed rules based on FAO Papers 29 and 56, with the limits listed in `data/fao_constants.yaml`.
- **Photos are not diagnosed by AI.** A pest photo is stored for a person to look at.

## Checks

- The FAO constants were checked against FAO Papers 29 and 56 by the author.
- The calculations, units and bot conversations are covered by automated tests.
- The bot was tested live on WhatsApp by people outside the project.
- Translations are drafts until native speakers have checked them, and are marked as drafts on the website.
- The voices are computer-generated, and are labelled "computer voice" on the website.
