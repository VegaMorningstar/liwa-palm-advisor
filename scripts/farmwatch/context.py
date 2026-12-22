"""Step 2c. What else stands on the ground: buildings, roads and named places, to cut out of the traced fields.

The satellite traces green ground at 10 m. At that size a road beside a farm, a petrol station or a school garden can end up
inside a field. Overture Maps joins the open building footprints (OpenStreetMap, Microsoft and Google, traced from aerial
photos at about 50 cm), OpenStreetMap's roads, and named places with their kind (school, shop, mosque, farm). refine.py
uses them to take roads and non-farm buildings out of the fields and to keep farm buildings whole.

    python scripts/farmwatch/context.py [--fresh]   ->  .cache/farmwatch/context/{buildings,roads,places,landuse}.parquet, osm_poi.json

Data: Overture Maps Foundation, release named in context/release.txt. Buildings: ODbL (OpenStreetMap) and CDLA Permissive 2.0
(Microsoft, Google). Roads and land use: OpenStreetMap contributors, ODbL. Places: CDLA Permissive 2.0. osm_poi.json: OpenStreetMap contributors (ODbL), via the Overpass API.
"""
from __future__ import annotations

import sys
import time

import duckdb
from cube import BBOX, CACHE

OUT = CACHE / "context"
S3 = "s3://overturemaps-us-west-2/release"
WANT = {
    "buildings": ("buildings", "building", "id, subtype, class, height, num_floors, names.primary AS name, sources[1].dataset AS source, ST_AsWKB(geometry) AS wkb"),
    "roads": ("transportation", "segment", "id, subtype, class, subclass, names.primary AS name, width_rules[1].value AS width, ST_AsWKB(geometry) AS wkb"),
    "places": ("places", "place", "id, names.primary AS name, basic_category AS category, taxonomy.hierarchy AS hierarchy, confidence, ST_AsWKB(geometry) AS wkb"),
    "landuse": ("base", "land_use", "id, subtype, class, names.primary AS name, ST_AsWKB(geometry) AS wkb"),
}


OSM_POI = """[out:json][timeout:180][bbox:22.8,53.25,23.45,54.4];
(nwr[~"^(amenity|shop|office|tourism|leisure|healthcare)$"~"."];nwr["man_made"~"^(water_works|wastewater_plant|works|storage_tank)$"];nwr["power"~"^(substation|plant)$"];);
out center tags;"""


def osm_places() -> None:
    """Shops, fuel stations, mosques, schools, offices and the like from OpenStreetMap (Overpass), which Overture's places
    barely cover around Liwa. Kept as points with their tags."""
    f = OUT / "osm_poi.json"
    if f.exists() and "--fresh" not in sys.argv:
        return
    import httpx
    for url in ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter"):
        try:
            r = httpx.post(url, data={"data": OSM_POI}, timeout=240, headers={"User-Agent": "python-httpx"})
            r.raise_for_status()
            r.json()["elements"]
            break
        except (httpx.HTTPError, ValueError, KeyError) as e:
            print("overpass:", url, type(e).__name__)
    else:
        raise SystemExit("no Overpass server answered; try again later")
    f.write_text(r.text, "utf-8")
    print("osm places:", len(r.json()["elements"]))


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    c = duckdb.connect()
    c.sql("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET s3_region='us-west-2';")
    release = sorted({f.split("/")[4] for (f,) in c.sql(f"SELECT file FROM glob('{S3}/*/theme=places/type=place/*')").fetchall()})[-1]
    (OUT / "release.txt").write_text(release)
    x0, y0, x1, y1 = BBOX
    for name, (theme, kind, cols) in WANT.items():
        if (OUT / f"{name}.parquet").exists() and "--fresh" not in sys.argv:
            continue
        t = time.time()
        c.sql(f"""COPY (SELECT {cols} FROM read_parquet('{S3}/{release}/theme={theme}/type={kind}/*', hive_partitioning=1)
                  WHERE bbox.xmin < {x1} AND bbox.xmax > {x0} AND bbox.ymin < {y1} AND bbox.ymax > {y0})
                  TO '{OUT / name}.parquet' (FORMAT parquet)""")
        n = c.sql(f"SELECT count(*) FROM '{OUT / name}.parquet'").fetchall()[0][0]
        print(f"{name}: {n} from {release} in {time.time() - t:.0f} s", flush=True)
    osm_places()


if __name__ == "__main__":
    main()
