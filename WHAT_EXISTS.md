# What exists and what is new

## Existing tools, data and libraries I build on

| Item | What I use it for | Licence / terms |
|---|---|---|
| Sentinel-2 L2A (Copernicus, via Earth Search on AWS) | Per-block vegetation, moisture and soil brightness indices; change since 2019 | Free and open, attribution required |
| MOCCAE palm plantation polygons (UAE, via NYU Spatial Data Repository) | Block outlines on the dashboard | Per repository terms |
| Open-Meteo forecast API | Daily ET0, max temperature, wind | Non-commercial use; data CC BY 4.0 |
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
- A public farm dashboard: every mapped palm block with its current status against its own past.
