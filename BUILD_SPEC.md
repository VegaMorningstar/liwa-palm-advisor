# Liwa Palm Water Advisor — Build Spec

Hand this file to Claude Code as the brief. Build in the order of the phases below. Each phase has acceptance checks; do not move on until they pass.

Working name: **Liwa Palm Water Advisor** (rename freely).

---

## 0. Ground rules (read first)

**Hackathon rules (Tatweer Edition 2, Track 1)**
- Every commit must come from the project owner's GitHub account: `VegaMorningstar`. Claude Code must not commit or push from any other identity.

**GitHub identity and commit rules (mandatory)**
- Create the repo under the `VegaMorningstar` account, using that account's existing credentials (authenticated `gh` CLI or the configured Git credential helper). Do not create tokens, accounts or SSH keys.
- Before the first commit, set the repo-local identity to the `VegaMorningstar` account (`git config user.name` and `git config user.email`). Use the noreply email from that account's GitHub settings, or ask Rahul for the email to use. Do not guess it.
- **No Claude or AI co-author attribution anywhere in Git history:** no `Co-Authored-By: Claude ...` trailers, no "Generated with Claude Code" lines, no Claude session links in commit messages, PR descriptions or the repo description. Commit messages are plain descriptions of the change.
- If any hook, template or default adds such a trailer, remove it. Before each push, check with `git log --format=%B -n 20 | grep -i -E "claude|co-authored"` and fix any matches.
- AI use is still disclosed openly where the hackathon requires it: in `AI_TOOLS.md`, which lists every AI tool used and for what.
- Everything is open-sourced. **No personal data in the repo**: no names, phone numbers, or exact farm coordinates. Use anonymised IDs (`farm_01`, `block_01a`).
- Keep a running `AI_TOOLS.md` listing every AI tool used and for what. It is a required submission item.
- Keep a `WHAT_EXISTS.md` describing which existing tools, datasets and libraries the project builds on, and what is new.

**Data honesty rules**
- Never invent data, thresholds or results. Every constant in the advice engine must cite its source in a code comment (sources are listed in section 9).
- Satellite data shows **palm stress**, never soil salinity. No message, page, or chart may claim to measure salt from space.
- If any step fails or a source returns nothing, log it and report it. Do not fill gaps with made-up values.

**Licences and credits** (show on the website's Data page)
- Sentinel-2: Copernicus, free and open, attribution required.
- Landsat: USGS, public domain, credit "Landsat imagery courtesy of the U.S. Geological Survey".
- Open-Meteo: free API for non-commercial use, data CC BY 4.0, attribution required.
- FAO tables: cite FAO Irrigation and Drainage Paper 29 and Paper 56.
- EAD soil salinity layer: credit Environment Agency – Abu Dhabi; regional background only.
- EAD groundwater layers are restricted to government entities. **Do not use them.**

---

## 1. System overview

```
 Farm worker (WhatsApp)                 Owner (WhatsApp, every few weeks)
        │  reading / photo / voice              ▲ one-screen summary image
        ▼                                       │
 ┌──────────────── Bot service (FastAPI webhook) ────────────────┐
 │  parse → confirm → store reading → run advice → reply (en/hi/ar) │
 └──────────────────────────────┬──────────────────────────────────┘
                                │ reads
 ┌──────────────── Database (SQLite for MVP) ─────────────────────┐
 │ farms · blocks · users · readings · sat_obs · weather · advice  │
 └───────▲───────────────────────▲───────────────────────▲─────────┘
         │ daily job              │ every 5 days job      │ one-off
   Open-Meteo forecast     Earth Engine Sentinel-2   Landsat backtest
                            SAVI per block            (10–15 yr history)

 Static website (GitHub Pages): how it works, how to measure, join, data & credits — en/hi/ar
```

---

## 2. Repo structure

```
liwa-palm-advisor/
  README.md
  BUILD_SPEC.md
  AI_TOOLS.md
  WHAT_EXISTS.md
  .env.example              # no secrets committed
  pyproject.toml
  data/
    farms.example.geojson   # synthetic example only; real file is git-ignored
    fao_constants.yaml      # every constant + source
  src/advisor/
    config.py
    db.py                   # SQLite schema + helpers
    sources/
      openmeteo.py
      earthengine.py        # Sentinel-2 SAVI, Landsat backtest
      history.py            # WaPOR + ERA5-Land (history only)
      ead_layer.py          # EAD soil salinity layer query (background)
    engine/
      water_need.py
      salinity.py
      stress.py
      advice.py             # picks the one action
    i18n/
      en.json  hi.json  ar.json
    bot/
      app.py                # FastAPI webhook
      whatsapp.py           # send/receive helpers
      parse.py              # number extraction, photo, voice
      flows.py              # onboarding, reading, confirm, feedback
    jobs/
      daily_weather.py
      satellite_update.py
      weekly_advice.py
      owner_summary.py
    reports/
      summary_image.py      # matplotlib → PNG for WhatsApp
  notebooks/
    01_test_sources.ipynb
    02_backtest.ipynb
  site/                     # static website
    index.html  measure.html  join.html  data.html  privacy.html
    assets/  i18n/en.json hi.json ar.json
  tests/
```

Stack: Python 3.11+, FastAPI, httpx, earthengine-api, geopandas/shapely, pandas, matplotlib, SQLite. Website: plain HTML/CSS/JS, no framework, hosted on GitHub Pages.

---

## 3. Phase 1 — Test every data source (target: 8 Dec)

Write `notebooks/01_test_sources.ipynb` plus a script `scripts/check_sources.py` that prints PASS/FAIL per source. Use a **test polygon over Liwa farmland drawn by hand** (confirm on imagery that it covers palm farms; do not rely on a guessed coordinate).

| # | Source | Access | Test | Pass if |
|---|---|---|---|---|
| 1 | Open-Meteo forecast | `https://api.open-meteo.com/v1/forecast` with `daily=et0_fao_evapotranspiration,temperature_2m_max,wind_speed_10m_max`, `timezone=Asia/Dubai` | Fetch 7-day forecast for the test polygon centroid | 7 daily ET0 values, plausible range (roughly 2–12 mm/day) |
| 2 | Sentinel-2 SR | Earth Engine `COPERNICUS/S2_SR_HARMONIZED` | Last 60 days over test polygon, cloud-masked, compute SAVI | ≥ 5 usable dates; SAVI on palms clearly above bare sand nearby |
| 3 | Cloud mask | Use the S2 Scene Classification band (`SCL`) or Earth Engine's Cloud Score+ collection for S2 if available | Mask clouds, shadows, haze | Masked dates removed; no obviously cloudy values |
| 4 | Landsat 8/9 C2 L2 | `LANDSAT/LC08/C02/T1_L2`, `LANDSAT/LC09/C02/T1_L2` (add `LANDSAT/LE07/C02/T1_L2`, `LANDSAT/LT05/C02/T1_L2` for older years) | Annual median SAVI 2010–2026 | Continuous series; apply C2 L2 surface reflectance scale factors from the USGS/Earth Engine docs |
| 5 | WaPOR v3 (history) | Earth Engine `FAO/WAPOR/3/L1_AETI_D` | Dekadal actual ET over the test area | Values returned; record latest available date |
| 6 | ERA5-Land (history) | Earth Engine `ECMWF/ERA5_LAND/DAILY_AGGR` | 2015–2025 daily temperature | Values returned; record latest date. Note: some evaporation bands have known sign/naming issues, so use only temperature/wind/humidity from here |
| 7 | EAD soil salinity layer | ArcGIS REST: `arcgis.sdi.abudhabi.ae/agspublish/rest/services/OpenData/ADSDI_OpenData/MapServer/181/query` (`f=geojson`) | Query features intersecting Liwa | Features returned; save to `data/ead_soil_salinity_liwa.geojson` with credit |

Write results to `docs/source_check.md` (date run, latest data date per source, PASS/FAIL, notes).

**Earth Engine setup:** register a Google Cloud project for **non-commercial** Earth Engine use (Community tier needs a billing account on file; individuals using it non-commercially are eligible). Auth with `earthengine authenticate`, then `ee.Initialize(project=...)`.

**SAVI formula** (Sentinel-2: NIR = B8, Red = B4; Landsat 8/9: NIR = SR_B5, Red = SR_B4):
```
SAVI = 1.5 * (NIR - Red) / (NIR + Red + 0.5)
```
Reflectance must be scaled to 0–1 first (S2 SR: divide by 10000).

---

## 4. Phase 2 — Farms, database, advice engine (target: 10 Dec, Check-in 2)

### 4.1 Farm onboarding
- Each farm is drawn by hand as a polygon (and optionally split into 2–4 blocks) on Sentinel-2 imagery, e.g. in geojson.io or QGIS.
- Real polygons live in `data/farms.geojson`, which is **git-ignored**. Commit only `farms.example.geojson` with synthetic shapes.
- Farm record fields: `farm_id`, `block_ids`, `irrigation_method` (flood / basin / bubbler / drip, asked at sign-up), `typical_irrigation` (worker's own description, e.g. "40 minutes every 2 days"), `language` (en/hi/ar), `consent_at`.

### 4.2 Database (SQLite)
```
users(user_id, phone_hash, role[worker|owner], farm_id, language, consent_at)
farms(farm_id, irrigation_method, typical_irrigation, created_at)
blocks(block_id, farm_id, geom_wkt)
readings(id, farm_id, user_id, ec_ms_cm, source[text|photo|voice], confirmed, taken_at)
weather(farm_id, date, et0_mm, tmax_c, wind_max)
sat_obs(block_id, date, savi, n_pixels, cloud_free_pct)
baseline(block_id, doy_window, savi_median, savi_mad, years_used)
advice(id, farm_id, week, action_code, params_json, sent_at, followed)
feedback(id, farm_id, text, created_at)
```
Store a salted hash of phone numbers, never raw numbers in exports. The raw number is needed only at send time; keep it in a separate local secrets table that is never committed or exported.

### 4.3 Constants (`data/fao_constants.yaml`, each with a source)
- **Date palm crop coefficient (FAO-56, Table 12):** Kc ini 0.90, mid 0.95, end 0.95. Mature palms: use 0.95.
- **Date palm salt tolerance (FAO-29, Table 4):**

  | Yield potential | ECe (soil) dS/m | ECw (water) dS/m |
  |---|---|---|
  | 100% | 4.0 | 2.7 |
  | 90% | 6.8 | 4.5 |
  | 75% | 11 | 7.3 |
  | 50% | 18 | 12 |
  | 0% (max) | 32 | 21 |

- Meter units: HI98304 reads mS/cm. **1 mS/cm = 1 dS/m.** No conversion needed.
- Caveat to keep in comments and on the Data page: a published review notes newer Israeli evidence questions the 4.0 dS/m soil threshold, so bands are guidance.

### 4.4 Water need (`engine/water_need.py`)
```
ETc_week = Kc * sum(ET0_daily over next 7 days)          # FAO-56
```
Compare `ETc_week` with the previous 7 days' ETc to get a **relative** change. Each farm's exact water volume is not known, so advice is expressed as a % change from the farm's usual practice, never as absolute litres.

### 4.5 Salinity and leaching (`engine/salinity.py`)
- Band the confirmed water reading `ECw`:
  - `< 2.7` → band 0 (no expected yield loss)
  - `2.7–4.5` → band 1 (up to ~10% loss)
  - `4.5–7.3` → band 2 (~10–25% loss)
  - `7.3–12` → band 3 (~25–50% loss)
  - `>= 12` → band 4 (severe; refer to extension officer)
- Leaching requirement (FAO-29):
  - Surface/flood/basin: `LR = ECw / (5 * ECe_target - ECw)`, with `ECe_target = 4.0` (100% yield) or the band's ECe for a realistic target.
  - Drip/bubbler (high-frequency): `LR = ECw / (2 * max_ECe)`, `max_ECe = 32`.
- Applied water factor: `1 / (1 - LR)`. Report the extra water as a percentage over crop need, rounded to the nearest 5%, and **capped at +30%** for the MVP (tunable; document the cap).
- Leaching only works where water drains below the roots. Add an onboarding question: "Does water pool on the surface for long after irrigation?" If yes, do not recommend extra leaching; recommend checking drainage instead.

### 4.6 Palm stress (`engine/stress.py`)
- For each block and each cloud-free Sentinel-2 date: mean SAVI over block pixels (require ≥ 70% cloud-free pixels).
- Baseline: for each block, median and MAD of SAVI in the same ±15-day window over the previous 3 years (Sentinel-2 archive from 2019 onwards is enough).
- Anomaly: `z = (savi - median) / (1.4826 * MAD)`.
- **Stress flag:** 2 or more consecutive observations with `z <= -1.5` (tunable). Stress clears after 2 observations above `-1.0`.
- Always store the reason why a block is flagged (dates, z values) for the owner report.

### 4.7 Advice selection (`engine/advice.py`)
Pick **one** action per farm per week, highest priority first:

| Priority | Condition | Action code | Message gist |
|---|---|---|---|
| 1 | No confirmed reading in 10+ days | `ASK_READING` | Please test your water and send the number |
| 2 | Band 4 | `REFER_EXTENSION` | Water is above safe limits for palms; contact your agricultural extension officer |
| 3 | Stress flag on a block AND band ≥ 2 | `STRESS_SALT` | Block X weakening and water is salty: increase run time by N% and check drippers/basins there |
| 4 | Stress flag on a block, band ≤ 1 | `STRESS_CHECK` | Block X weakening: check for blocked drippers, leaks, pests, recent pruning |
| 5 | Band ≥ 1 and drainage OK | `LEACH` | Water salt is {ECw}: run each irrigation N% longer this week |
| 6 | Weekly ETc up ≥ 15% vs last week | `HEAT_UP` | Hotter week: increase by N%, water early morning |
| 7 | Weekly ETc down ≥ 15% | `HEAT_DOWN` | Cooler week: you can reduce by N% |
| 8 | Otherwise | `STEADY` | Water and palms look steady; no change |

Always add a timing line on hot days (Tmax ≥ 42 °C, tunable): "Water early morning or evening, not midday."

Unit tests: one test per row, plus edge cases (missing weather, no satellite data, reading typo like 62 instead of 6.2).

---

## 5. Phase 3 — WhatsApp bot (target: 12 Dec)

### 5.1 Setup
- Meta developer account → app → WhatsApp → API Setup. This gives a **test business number** that can message **up to 5 verified recipient numbers**. Add the project lead's phone plus 2–3 farm workers.
- Replace the dashboard's temporary token (expires quickly) with a **system-user permanent token**. Store it in `.env` only.
- Webhook: FastAPI `GET /webhook` (verify token handshake) and `POST /webhook` (messages). Validate the `X-Hub-Signature-256` header with the app secret.
- Hosting for the demo: run the service on a machine with a public HTTPS URL. Options include a free-tier host or a tunnel such as Cloudflare Tunnel. Check current free-tier limits before choosing.

### 5.2 Messaging-window rule (important)
WhatsApp allows free-form replies only within **24 hours of the user's last message**. Messages outside that window must use **pre-approved templates**.
- Design so the **worker messages first** each week (sending a reading opens the window), and the advice arrives as the reply.
- The weekly reminder ("time to test your water") is business-initiated, so create and submit a short template in all three languages early. Until approved, send reminders manually.
- Confirm the current rules in Meta's docs when building.

### 5.3 Conversation flows (`bot/flows.py`)
1. **Join:** user sends "hi" → language picker (buttons: English / हिन्दी / العربية) → consent message (what is collected, why, how to stop) → `YES` button → link to farm (the project lead pre-registers farm IDs; user sends a short join code given in person).
2. **Reading:** user sends a number, a photo of the meter screen, or a voice note.
   - Text: extract the first number; accept `6.2`, `6,2`, Arabic-Indic digits (`٦٫٢`) and Devanagari digits (`६.२`).
   - Plausibility: 0.1–20 mS/cm (meter range). Outside the range → ask again.
   - Photo (stretch goal): OCR the display; always confirm.
   - Voice (stretch goal): transcribe with Whisper (`language` hint from the user's setting), extract the number, always confirm.
   - **Always confirm**: "You sent 6.2. Correct?" [Yes] [No]. Only confirmed readings are stored as `confirmed=1`.
3. **Advice:** after confirmation, run the engine and reply with the one action (section 4.7), in the user's language.
4. **Feedback:** two days later (inside the window only if the user has messaged since; otherwise via template), ask "Did you try this?" [Yes] [No] [Problem]. Store the answer.
5. **Owner summary:** every 2–3 weeks, send the owner a PNG (section 7).
6. **Stop:** "STOP" in any language deletes the user's contact and ends messages.

### 5.4 Language handling
- All user-facing strings come from `i18n/{en,hi,ar}.json` with keys like `advice.LEACH` and placeholders `{block}`, `{pct}`, `{ec}`.
- Arabic: right-to-left; keep numbers readable (Western digits are fine and widely used in the UAE; accept Arabic-Indic digits in input).
- Hindi: Devanagari script. Many South Asian workers speak Hindi or Urdu, which are mutually intelligible when spoken but use different scripts. Voice notes help here. Add Urdu later if the pilot farms ask for it.
- **Translations must be checked by a native speaker before the pilot.** Machine-translated strings are acceptable only as a first draft. Keep messages short (≤ 2 lines) and avoid technical terms ("salt in the water", not "electrical conductivity").

---

## 6. Phase 4 — Website (target: 13 Dec)

Static site in `site/`, hosted on GitHub Pages. Mobile-first: most visitors will be on phones. Language switcher on every page (en / hi / ar); Arabic sets `<html dir="rtl" lang="ar">`. Strings in `site/i18n/*.json`, loaded client-side. No tracking scripts.

**Pages**
1. **Home / How it works:** the problem in 3 sentences, the weekly loop as a simple diagram (test water → send → get one action), and what the tool does *not* do (it does not measure soil salt from space).
2. **How to measure your water:** step-by-step with photos or drawings for the HI98304. **Take the exact steps, calibration solution and care instructions from Hanna's official HI98304 manual; do not invent them.** General outline: take the sample where water leaves the well or tank, immerse the probe to the marked level, wait for a stable reading, send the number, rinse the probe with clean water.
3. **Join:** a `wa.me` link and QR code to the bot number, the join steps, and what to expect each week.
4. **Data and methods:** every source with its credit and licence (section 0), the FAO tables used, the SAVI method in plain language, and limitations.
5. **Privacy:** what is collected (water readings, farm area, language), what is not (no names in public data), how readings may later be shared as anonymised, area-level data for community science, how to stop.
6. **(Optional) Results:** backtest maps and pilot summary, added after the pilot.

Accessibility: large text, high contrast, alt text on every image, works without JavaScript for the core content where practical.

---

## 7. Phase 5 — Owner summary and backtest (target: 14 Dec)

**Owner summary PNG** (`reports/summary_image.py`), one screen, labels in the owner's language:
- Water salt trend: confirmed readings over time with band colours.
- Block stress: small chart of SAVI vs baseline per block, flagged weeks highlighted.
- Advice sent and whether it was followed.
- One-line footer with data credits.

**Backtest** (`notebooks/02_backtest.ipynb`):
- Annual median SAVI 2010–2026 from Landsat over Liwa farm areas.
- Identify farm areas with a sustained decline. Produce 2–3 before/after maps and a chart for the deck.
- State clearly that a decline has many possible causes; the dashboard shows it as the kind of change the tool aims to catch early.

---

## 8. Phase 6 — Pilot, evidence and submission

**Pilot (9–15 Dec, Milestone 3 pass/fail on 15 Dec: working core tested with ≥ 2 real people)**
- 2–3 Liwa farms, each with a meter. Readings at least twice in the period.
- Log every interaction. Collect short quotes from workers and owners (with permission, anonymised).
- Fix bugs daily.

**Final submission (19 Dec, 23:59)**
- GitHub repo: working code, README with setup steps, `AI_TOOLS.md`, `WHAT_EXISTS.md`, no personal data.
- Demo video ≤ 3 minutes: problem → a worker sends a reading → advice arrives in Hindi/Arabic → owner summary → backtest map → community science vision.
- Deck ≤ 8 slides. Include the salt-and-pumping cycle diagram showing where the tool cuts in.

**Long-term (deck only, not built now):** community science. Meters distributed to more farms, readings feeding an open, anonymised, area-level record of irrigation water salinity in Liwa that complements EAD monitoring. Design implications already built in: meter model recorded, confirmed readings only, consent stored, anonymised IDs.

---

## 9. Sources for every constant and claim

- FAO Irrigation and Drainage Paper 29, *Water quality for agriculture*, Table 4 (date palm salt tolerance) and leaching requirement equations — https://www.fao.org/3/t0234e/T0234E03.htm
- FAO Irrigation and Drainage Paper 56, *Crop evapotranspiration*, Table 12 (date palm Kc) — https://www.fao.org/3/x0490e/x0490e0b.htm
- Open-Meteo terms and licence — https://open-meteo.com/en/terms
- Earth Engine non-commercial tiers — https://developers.google.com/earth-engine/guides/noncommercial_tiers
- Sentinel-2 SR Harmonized (Earth Engine catalog) — `COPERNICUS/S2_SR_HARMONIZED`
- Landsat 9 C2 L2 (Earth Engine catalog) — https://developers.google.com/earth-engine/datasets/catalog/LANDSAT_LC09_C02_T1_L2
- WhatsApp Cloud API get-started (test number, 5 recipients) — https://developers.facebook.com/docs/whatsapp/cloud-api/get-started/
- EAD soil salinity layer 181 — https://arcgis.sdi.abudhabi.ae/agspublish/rest/services/OpenData/ADSDI_OpenData/MapServer/181
- Date palm salt-threshold caveat — Experimental Agriculture review, "Water relations and irrigation requirements of the date palm" (Cambridge)

---

## 10. Build order checklist

- [ ] Repo created under `VegaMorningstar`, local Git identity set, no AI co-author trailers in history
- [ ] Repo, licence (MIT or Apache-2.0), `.gitignore` (farms.geojson, .env, *.db), `AI_TOOLS.md`, `WHAT_EXISTS.md`
- [ ] Phase 1: `check_sources.py` all PASS, `docs/source_check.md` written
- [ ] Phase 2: DB, constants file, engine + unit tests green
- [ ] Phase 3: webhook live, join → reading → confirm → advice working in en/hi/ar with the project lead's phone
- [ ] Template for weekly reminder submitted to Meta
- [ ] Phase 4: site live on GitHub Pages in 3 languages, translations reviewed by native speakers
- [ ] Phase 5: owner summary PNG, backtest maps
- [ ] Pilot with ≥ 2 real farms by 15 Dec
- [ ] Video, deck, final repo by 19 Dec 23:59
