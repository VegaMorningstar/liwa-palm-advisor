# What exists and what is new

## Existing tools, data and libraries we build on

| Item | What we use it for | Licence / terms |
|---|---|---|
| Sentinel-2 SR Harmonized (Copernicus, via Earth Engine) | Per-block SAVI for palm stress | Free and open, attribution required |
| Landsat 5/7/8/9 Collection 2 Level-2 (USGS, via Earth Engine) | 2010–2026 SAVI backtest | Public domain |
| Open-Meteo forecast API | Daily ET0, max temperature, wind | Non-commercial use; data CC BY 4.0 |
| FAO WaPOR v3, ERA5-Land (via Earth Engine) | History only (actual ET, temperature) | Per dataset terms |
| FAO Irrigation and Drainage Paper 29 | Date palm salt tolerance, leaching equations | Citation |
| FAO Irrigation and Drainage Paper 56 | Date palm crop coefficient (Kc) | Citation |
| EAD soil salinity layer (open data, layer 181) | Regional background only | Credit Environment Agency – Abu Dhabi |
| WhatsApp Cloud API (Meta) | Messaging with workers and owners | Meta platform terms |
| Hanna HI98304 EC meter | Water salinity readings in the field | Commercial hardware |
| Noto Nastaliq Urdu font (Noto Project) | Urdu text on the website | SIL Open Font License 1.1 |
| Python libraries: FastAPI, httpx, earthengine-api, geopandas, shapely, pandas, matplotlib | Service, data access, analysis, charts | Open source |

## What is new (built in this project)

- An advice engine that turns one water reading, the weather forecast and palm stress into **one** weekly action per farm, expressed as a % change from the farm's usual practice.
- A per-block palm stress detector: robust z-score of SAVI against the block's own same-season baseline.
- A WhatsApp flow in English, Hindi, Arabic and Urdu, designed for farm workers: send a number, confirm it, get one action.
- A one-screen owner summary image.
- A Landsat backtest of SAVI decline over Liwa farm areas.
