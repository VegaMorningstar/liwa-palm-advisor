"""Pictures and outlines for the opening of the journey (proof page): Earth, the UAE, Al Dhafra.

    python scripts/3d/earth_assets.py        ->  site/assets/journey/earth/

world.webp, world-s.webp, gulf.webp   NASA Blue Marble Next Generation (August 2004), through NASA GIBS
uae.webp                              VIIRS on NOAA-20, 1 October 2025, one of the clearest days over the UAE, through NASA GIBS
outlines.json                         the UAE (Natural Earth, public domain) and the Al Dhafra region (OpenStreetMap, ODbL), the latter
                                      cut to the land. Outlines are simplified and show the place, not a legal border.
"""
from __future__ import annotations

import io
import json
from pathlib import Path

import httpx
from PIL import Image
from shapely.geometry import LineString, box, mapping, shape
from shapely.ops import polygonize, unary_union

OUT = Path(__file__).resolve().parents[2] / "site" / "assets" / "journey" / "earth"
GIBS = "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi"
UA = {"User-Agent": "journey-assets/1.0"}
UAE_DAY = "2025-10-01"


def picture(layer: str, day: str, b: tuple[float, float, float, float], w: int, h: int) -> Image.Image:
    r = httpx.get(GIBS, timeout=180, params={"SERVICE": "WMS", "REQUEST": "GetMap", "VERSION": "1.3.0", "CRS": "EPSG:4326", "FORMAT": "image/jpeg", "LAYERS": layer,
                                             "BBOX": f"{b[1]},{b[0]},{b[3]},{b[2]}", "WIDTH": w, "HEIGHT": h, "TIME": day})
    r.raise_for_status()
    return Image.open(io.BytesIO(r.content)).convert("RGB")


def region(name: str) -> object:
    q = f'[out:json][timeout:90];rel["boundary"="administrative"]["name:en"="{name}"];out geom;'
    for _ in range(4):
        for u in ("https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass-api.de/api/interpreter"):
            try:
                r = httpx.post(u, data={"data": q}, timeout=120, headers=UA)
                e = r.json()["elements"][0]
            except (httpx.HTTPError, ValueError, LookupError):
                continue
            ways = [LineString([(p["lon"], p["lat"]) for p in m["geometry"]]) for m in e["members"] if m["type"] == "way" and m.get("role") != "inner"]
            return unary_union(list(polygonize(unary_union(ways))))
    raise SystemExit("OpenStreetMap did not answer")


def rings(g, tol: float, least: float) -> list:
    g = g.simplify(tol)
    parts = [p for p in (g.geoms if hasattr(g, "geoms") else [g]) if p.area > least]
    return [[[round(x, 3), round(y, 3)] for x, y in mapping(p)["coordinates"][0]] for p in sorted(parts, key=lambda p: -p.area)]


def fields() -> None:
    f = json.loads((OUT.parents[2] / "dash" / "fields.json").read_text("utf-8"))["features"]
    (OUT / "fields.json").write_text(json.dumps([[round(x["properties"]["lon"] * 1e4), round(x["properties"]["lat"] * 1e4)] for x in f], separators=(",", ":")))


def main() -> None:
    fields()
    OUT.mkdir(parents=True, exist_ok=True)
    world = picture("BlueMarble_NextGeneration", "2004-08-01", (-180, -90, 180, 90), 4096, 2048)
    world.save(OUT / "world.webp", quality=74, method=6)
    world.resize((2048, 1024), Image.LANCZOS).save(OUT / "world-s.webp", quality=74, method=6)
    picture("BlueMarble_NextGeneration", "2004-08-01", (38, 12, 70, 36), 2048, 1536).save(OUT / "gulf.webp", quality=76, method=6)
    picture("VIIRS_NOAA20_CorrectedReflectance_TrueColor", UAE_DAY, (50.5, 22, 57.5, 27), 2048, 1464).save(OUT / "uae.webp", quality=80, method=6)
    ne = httpx.get("https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson", timeout=180, headers=UA).json()
    uae = shape(next(f["geometry"] for f in ne["features"] if f["properties"]["ADM0_A3"] == "ARE"))
    dhafra = region("Al Dhafrah Region").intersection(uae.buffer(0.01)).intersection(box(50, 22, 56, 26))
    (OUT / "outlines.json").write_text(json.dumps({"uae": rings(uae, 0.008, 0.004), "dhafra": rings(dhafra, 0.008, 0.004), "day": UAE_DAY}, separators=(",", ":")))
    for f in sorted(OUT.iterdir()):
        print(f.name, f.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
