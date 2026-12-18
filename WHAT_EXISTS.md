# What exists and what is new

## Existing tools, data and libraries I build on

| Item | What I use it for | Licence / terms |
|---|---|---|
| Sentinel-2 L2A (Copernicus, via Earth Search on AWS) | Ten years of vegetation and moisture for every field; change since 2019 | Free and open, attribution required |
| MOCCAE palm plantation polygons (UAE, via NYU Spatial Data Repository) | Outlines of the 132 official blocks on the farm watch map; check on the traced fields | Per repository terms |
| Open-Meteo forecast API | Daily ET0, max temperature, wind | Non-commercial use; data CC BY 4.0 |
| Landsat 8/9 Collection 2 (USGS, via Microsoft Planetary Computer) | Surface heat of each field, one input to the one-year risk | Public domain, credit USGS |
| AlphaEarth Foundations Satellite Embedding (Google and Google DeepMind, via Source Cooperative) | Edges between plots and palm land at 10 m | CC BY 4.0 |
| OpenStreetMap | Village names on the farm map (`site/dash/places.json`) | ODbL, credit OpenStreetMap contributors |
| FAO Desert Locust Bulletin | Locust level for the region | Citation |
| NOAA Global Historical Climatology Network hourly (GHCNh) | Real thermometer readings: five stations to check the forecasts, and the old Liwa air base to correct them for Liwa | Open, US Government |
| FAO Irrigation and Drainage Paper 29 | Date palm salt tolerance, leaching equations | Citation |
| FAO Irrigation and Drainage Paper 56 | Date palm crop coefficient (Kc) | Citation |
| EAD soil salinity layer (open data, layer 181) | Regional background only | Credit Environment Agency – Abu Dhabi |
| WhatsApp Cloud API (Meta) | Messaging with workers and owners | Meta platform terms |
| Hanna HI98304 EC meter | Water salinity readings in the field | Commercial hardware |
| Noto Nastaliq Urdu font (Noto Project) | Urdu text on the website | SIL Open Font License 1.1 |
| Python libraries: FastAPI, httpx, geopandas, shapely, rasterio, numpy, edge-tts | Service, data access, analysis, charts | Open source |

## What is new (built in this project)

- An advice engine that turns one water reading, the weather forecast and palm stress into **one** weekly action per farm, expressed as a % change from the farm's usual practice.
- A per-block palm stress detector: robust z-score of SAVI against the block's own same-season baseline.
- A WhatsApp flow in 11 languages, designed for farm workers: send a number, confirm it, get one action.
- A public farm watch map: 7,204 fields with status, one-year risk, trend, clusters and a visit-first list, a walk-forward backtest, and a quality-control record of every satellite picture used.
- Satellite status that reaches the farm: the same WhatsApp bot sends the alert, asks for a meter reading and answers with one action.
- Weather warnings with sourced limits, with past forecasts checked against five real weather stations. Wind forecasts failed that check, so wind warnings are not sent.
