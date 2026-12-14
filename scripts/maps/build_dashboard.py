"""Build the data for the farm dashboard from free, open sources (no accounts).

Sources
  * MOCCAE palm-plantation polygons (UAE, mirrored by NYU/UT Austin; downloaded December 2018): the block shapes.
  * Sentinel-2 L2A from Earth Search (AWS): NDVI, NDMI, SI, NDRE per block, cloud-masked with the scene classification.
  * Open-Meteo archive: weekly ET0 and rain, context for the charts.
  * EAD Abu Dhabi Soil Survey, layer SoilSalinity0_50cm (OpenData service): reference overlay only.

Rules kept from the spec (BUILD_SPEC 4.6): a block needs >= 70% clear pixels on a date; the baseline is the median and
MAD of the same +-15-day window in the previous 3 years; a block is flagged after 2 consecutive observations with
z <= -1.5. No block gets a cause here: none of these blocks has a farm reading, so the output is a vigour change,
never a diagnosis. Shows plants, never soil salt.

    python scripts/maps/build_dashboard.py [--cache DIR] [--limit N]

Output: site/dash/{meta.json, blocks.json, soil.json, block/<id>.json}
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import sys
import threading
import zipfile
from concurrent.futures import ProcessPoolExecutor, as_completed
from datetime import date, datetime, timedelta
from pathlib import Path

import geopandas as gpd
import httpx
import numpy as np
import rasterio
from rasterio.features import geometry_mask
from rasterio.warp import transform_geom
from rasterio.windows import Window, from_bounds
from shapely.geometry import mapping, shape
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(Path(__file__).parent))
from advisor.engine.stress import baseline as base_stats, run_flags, z_score  # noqa: E402
import s2  # noqa: E402

OUT = ROOT / "site" / "dash"
BBOX = (53.25, 22.80, 54.40, 23.45)
MOCCAE_URL = "https://archive.nyu.edu/retrieve/123826/nyu_2451_44247.zip"
EAD_URL = "https://arcgis.sdi.abudhabi.ae/agspublish/rest/services/OpenData/ADSDI_OpenData/MapServer/181/query"
OPENMETEO = "https://archive-api.open-meteo.com/v1/archive"
MIN_HA = 0.5
MIN_CLEAR = 0.70
VALID_SCL = (4, 5)
TODAY = date(2026, 12, 12)
BASE_YEARS = (2023, 2024, 2025)
INDEX_KEYS = ("ndvi", "ndmi", "si", "ndre")
# Minimum spread for the z-score, in each index's own units (about the pixel-to-pixel noise of Sentinel-2 indices over a
# palm block). A tunable design parameter: it stops a very steady history giving z = -47 for a small change.
MIN_SPREAD = {"ndvi": 0.03, "ndmi": 0.03, "si": 0.02, "ndre": 0.02}
# Physical range of each index. A block mean outside it is a calculation artefact (a few pixels with non-physical, negative
# reflectance after the L2A offset pull the mean of per-pixel ratios out of range), never a plant measurement: it is dropped.
VALID_RANGE = {"ndvi": (-1.0, 1.0), "ndmi": (-1.0, 1.0), "si": (0.0, 1.0), "ndre": (-1.0, 1.0)}


def qa(series: list[dict]) -> tuple[list[dict], int]:
    """The series with every out-of-range index value set to None, and how many values that was."""
    out, n = [], 0
    for o in series:
        o = dict(o)
        for k, (lo, hi) in VALID_RANGE.items():
            v = o.get(k)
            if v is not None and not (lo <= v <= hi):
                o[k] = None
                n += 1
        out.append(o)
    return out, n
ASSETS = {"red": "red", "green": "green", "nir": "nir", "swir": "swir16", "re1": "rededge1", "re2": "rededge2", "scl": "scl"}


def windows() -> list[tuple[str, str, str]]:
    """(label, start, end). The current season densely, earlier months once each, and 3 baseline seasons."""
    w = []
    for y in BASE_YEARS:
        w.append((f"base{y}", f"{y}-10-15", f"{y + 1}-01-05"))
    w.append(("season", "2026-10-15", TODAY.isoformat()))
    for (a, b) in [("2025-12-01", "2025-12-31"), ("2026-01-01", "2026-01-31"), ("2026-02-01", "2026-02-28"), ("2026-03-01", "2026-03-31"),
                   ("2026-04-01", "2026-04-30"), ("2026-05-01", "2026-05-31"), ("2026-06-01", "2026-06-30"), ("2026-07-01", "2026-07-31"),
                   ("2026-08-01", "2026-08-31"), ("2026-09-01", "2026-09-30"), ("2026-10-01", "2026-10-14")]:
        w.append((f"m{a[:7]}", a, b))
    return w


# ---------------------------------------------------------------- blocks
def load_blocks(cache: Path) -> gpd.GeoDataFrame:
    shp = next(cache.glob("**/palmtrees.shp"), None)
    if shp is None:
        cache.mkdir(parents=True, exist_ok=True)
        r = httpx.get(MOCCAE_URL, follow_redirects=True, timeout=120)
        r.raise_for_status()
        zipfile.ZipFile(io.BytesIO(r.content)).extractall(cache)
        shp = next(cache.glob("**/palmtrees.shp"))
    g = gpd.read_file(shp).to_crs(4326).cx[BBOX[0]:BBOX[2], BBOX[1]:BBOX[3]].copy()
    g["area_ha"] = g.to_crs(32640).area / 1e4
    g = g[g.area_ha >= MIN_HA].copy()
    g["id"] = ["p%04d" % int(i) for i in g["OBJECTID"]]
    g["geometry"] = g.geometry.make_valid()
    return g.reset_index(drop=True)


# ---------------------------------------------------------------- satellite
_tl = threading.local()


def _open(href: str):
    cache = getattr(_tl, "ds", None)
    if cache is None:
        cache = _tl.ds = {}
    if href not in cache:
        if len(cache) > 60:
            for d in cache.values():
                d.close()
            cache.clear()
        cache[href] = rasterio.open(href)
    return cache[href]


def _refl(item, key, win_bounds_utm, shape_hw, ds_crs_cache):
    a = item["assets"][ASSETS[key]]
    meta = (a.get("raster:bands") or [{}])[0]
    scale, off = meta.get("scale", 1e-4), meta.get("offset", 0.0)
    src = _open(a["href"])
    win = from_bounds(*win_bounds_utm, transform=src.transform)
    arr = src.read(1, window=win, out_shape=shape_hw, boundless=False, resampling=rasterio.enums.Resampling.nearest)
    if key == "scl":
        return arr
    refl = arr.astype("float32") * scale + off
    return np.where((arr > 0) & (refl > 0), refl, np.nan)   # non-positive reflectance is not a measurement: left out of the means


def observe(item, geom4326) -> dict | None:
    """Zonal means of the four indices for one block on one date. None if not enough clear pixels."""
    red_a = item["assets"]["red"]
    src = _open(red_a["href"])
    crs = src.crs
    g = shape(transform_geom("EPSG:4326", crs, mapping(geom4326)))
    minx, miny, maxx, maxy = g.bounds
    px = abs(src.transform.a)
    minx, miny = math.floor(minx / px) * px, math.floor(miny / px) * px
    maxx, maxy = math.ceil(maxx / px) * px, math.ceil(maxy / px) * px
    h, w = int(round((maxy - miny) / px)), int(round((maxx - minx) / px))
    if h < 2 or w < 2 or h * w > 4_000_000:
        return None
    bounds = (minx, miny, maxx, maxy)
    tr = rasterio.transform.from_bounds(*bounds, w, h)
    inside = ~geometry_mask([mapping(g)], out_shape=(h, w), transform=tr, all_touched=False)
    n = int(inside.sum())
    if n < 4:
        return None
    b = {k: _refl(item, k, bounds, (h, w), None) for k in ASSETS}
    scl = b["scl"]
    ok = inside & np.isin(scl, VALID_SCL) & np.isfinite(b["red"]) & np.isfinite(b["nir"])
    clear = float(ok.sum()) / n
    if clear < MIN_CLEAR:
        return None
    red, green, nir, sw, r1, r2 = (b[k][ok] for k in ("red", "green", "nir", "swir", "re1", "re2"))
    with np.errstate(invalid="ignore", divide="ignore"):
        ndvi = (nir - red) / (nir + red)
        ndmi = (nir - sw) / (nir + sw)
        si = np.sqrt(np.clip(green * red, 0, None))
        ndre = (r2 - r1) / (r2 + r1)
    f = lambda a: None if not np.isfinite(np.nanmean(a)) else round(float(np.nanmean(a)), 4)  # noqa: E731
    return {"ndvi": f(ndvi), "ndmi": f(ndmi), "si": f(si), "ndre": f(ndre), "clear": round(clear, 2)}


def tile_of(item) -> str:
    return (item["properties"].get("grid:code") or "").replace("MGRS-", "")


def collect_items(cache: Path) -> dict[str, list[dict]]:
    """date -> best item per tile (lowest cloud), over all windows. Cached as JSON."""
    f = cache / "items.json"
    if f.exists():
        return json.loads(f.read_text())
    by_date: dict[str, dict[str, dict]] = {}
    for label, a, b in windows():
        found = s2.search(list(BBOX), a, b, max_cloud=40)
        pick: dict[str, dict] = {}
        for d, items in found.items():
            for it in items:
                by_date.setdefault(d, {})
                t = tile_of(it)
                if t not in by_date[d] or it["properties"]["eo:cloud_cover"] < by_date[d][t]["properties"]["eo:cloud_cover"]:
                    by_date[d][t] = it
        print(f"  {label}: {len(found)} dates", flush=True)
    out = {d: list(v.values()) for d, v in sorted(by_date.items())}
    cache.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(out))
    return out


def select_dates(items_by_date: dict[str, list[dict]]) -> dict[str, list[dict]]:
    """Few, clear dates: 12 per baseline season, 12 this season, one per earlier month. Keeps the run short."""
    def cloud(d):
        return float(np.mean([i["properties"]["eo:cloud_cover"] for i in items_by_date[d]]))
    keep = set()
    for label, a, b in windows():
        ds = sorted([d for d in items_by_date if a <= d <= b], key=cloud)
        keep.update(ds[:12] if (label.startswith("base") or label == "season") else ds[:1])
    keep.update(sorted(items_by_date)[-1:])           # always the newest scene
    return {d: items_by_date[d] for d in sorted(keep)}


def _scene(g) -> dict:
    """Runs in a worker process: one scene, every block inside it."""
    it, todo = g
    out = {}
    for key, geom in todo:
        try:
            out[key] = observe(it, geom)
        except Exception as e:  # noqa: BLE001  one bad read must not stop a long run
            out[key] = {"error": str(e)[:80]}
    for d_ in getattr(_tl, "ds", {}).values():
        d_.close()
    getattr(_tl, "ds", {}).clear()
    return out


def run_satellite(blocks, items_by_date, cache: Path, workers=12, cached_only=False) -> dict[str, list[dict]]:
    """One work unit per scene: open its bands once, then read every block that sits inside it."""
    fcache = cache / "obs.json"
    done = json.loads(fcache.read_text()) if fcache.exists() else {}
    pts = [(row["id"], row.geometry, row.geometry.representative_point()) for _, row in blocks.iterrows()]
    groups = []
    for d, items in items_by_date.items():
        taken = set()
        for it in items:
            todo = []
            for bid, geom, c in pts:
                key = f"{bid}|{d}"
                if key in done or bid in taken:
                    continue
                x0, y0, x1, y1 = it["bbox"]
                if x0 <= c.x <= x1 and y0 <= c.y <= y1 and _in_footprint(it, c):
                    todo.append((key, geom))
                    taken.add(bid)
            if todo:
                groups.append((it, todo))
        for bid, geom, c in pts:           # blocks no scene of this date covers
            if bid not in taken and f"{bid}|{d}" not in done:
                done[f"{bid}|{d}"] = None
    if cached_only:
        groups = []
    total = sum(len(t) for _, t in groups)
    print(f"satellite reads: {total} in {len(groups)} scenes (cached {len(done)})", flush=True)
    n_done = 0
    with ProcessPoolExecutor(workers) as ex:
        futs = [ex.submit(_scene, g) for g in groups]
        for fu in as_completed(futs):
            res = fu.result()
            done.update(res)
            n_done += len(res)
            fcache.write_text(json.dumps(done))
            print(f"  {n_done}/{total}", flush=True)
    fcache.write_text(json.dumps(done))
    series: dict[str, list[dict]] = {}
    for key, r in done.items():
        if not r or "error" in r:
            continue
        bid, d = key.split("|")
        series.setdefault(bid, []).append({"date": d, **r})
    for v in series.values():
        v.sort(key=lambda o: o["date"])
    return series


def _in_footprint(it, pt) -> bool:
    g = it.get("geometry")
    return True if not g else shape(g).contains(pt)


# ---------------------------------------------------------------- weather
def weekly_weather(blocks, cache: Path) -> dict[str, dict[str, dict]]:
    """Weekly ET0 and rain per ~0.1 degree cell, from Open-Meteo's archive (free, no key)."""
    f = cache / "weather.json"
    wx = json.loads(f.read_text()) if f.exists() else {}
    cells = {(round(p.x, 1), round(p.y, 1)) for p in blocks.geometry.representative_point()}
    import time
    for lon, lat in sorted(cells):
        k = f"{lon},{lat}"
        if k in wx:
            continue
        for attempt in range(5):               # the free tier rate-limits bursts: wait and retry, never crash the run
            r = httpx.get(OPENMETEO, params={"latitude": lat, "longitude": lon, "start_date": "2025-11-20", "end_date": TODAY.isoformat(),
                                             "daily": "et0_fao_evapotranspiration,precipitation_sum", "timezone": "Asia/Dubai"}, timeout=60)
            if r.status_code != 429:
                break
            time.sleep(20 * (attempt + 1))
        if r.status_code != 200:
            print(f"weather unavailable for {k} ({r.status_code}); charts will omit ET0 and rain there", flush=True)
            continue
        d = r.json()["daily"]
        wx[k] = {t: [e, p] for t, e, p in zip(d["time"], d["et0_fao_evapotranspiration"], d["precipitation_sum"])}
        f.write_text(json.dumps(wx))
        time.sleep(2)
    f.write_text(json.dumps(wx))
    return wx


def week_sum(wx_cell: dict, d: str) -> tuple[float | None, float | None]:
    end = date.fromisoformat(d)
    et = rain = 0.0
    n = 0
    for i in range(7):
        v = wx_cell.get((end - timedelta(days=i)).isoformat())
        if v and v[0] is not None:
            et += v[0]
            rain += v[1] or 0.0
            n += 1
    return (round(et, 1), round(rain, 1)) if n >= 5 else (None, None)


# ---------------------------------------------------------------- statistics
def doy_gap(a: str, b: str) -> int:
    da, db = date.fromisoformat(a), date.fromisoformat(b)
    g = abs(da.timetuple().tm_yday - db.timetuple().tm_yday)
    return min(g, 365 - g)


def baseline_for(series: list[dict], d: str, key: str) -> tuple[float, float, int] | None:
    vals = [o[key] for o in series if o.get(key) is not None and int(o["date"][:4]) in BASE_YEARS
            and o["date"][:4] != d[:4] and doy_gap(o["date"], d) <= 15]
    if len(vals) < 4:
        return None
    med, mad = base_stats(vals)
    return med, mad, len(vals)


def analyse(series: list[dict]) -> dict:
    """Current values, same-season baselines, z-scores and flags for one block."""
    now = [o for o in series if o["date"] >= "2026-10-15"]
    if not now:
        return {"status": "unknown"}
    last = now[-1]
    out = {"ndvi": last["ndvi"], "ndmi": last["ndmi"], "si": last["si"], "ndre": last["ndre"], "last_satellite_pass": last["date"], "satellite_source": "sentinel-2"}
    flags = []
    zs = {}
    for key in INDEX_KEYS:
        zseries = []
        for o in now:
            b = baseline_for(series, o["date"], key)
            v = o.get(key)
            z = z_score(v, b[0], b[1], floor=MIN_SPREAD[key]) if (b and v is not None) else None
            zseries.append((o["date"], z))
        bl = baseline_for(series, last["date"], key)
        out[f"{key}_baseline"] = round(bl[0], 4) if bl else None
        zs[key] = zseries[-1][1] if zseries else None
        st = run_flags([(d, (-z if key == "si" else z) if z is not None else None) for d, z in zseries])
        if st.flagged:
            flags.append(f"{key}_{'high' if key == 'si' else 'low'}")
    out["z"] = {k: (round(v, 2) if v is not None else None) for k, v in zs.items()}
    out["deviation_flags"] = flags
    have_base = out["ndvi_baseline"] is not None
    out["status"] = "flag" if "ndvi_low" in flags else ("normal" if have_base else "unknown")
    return out


# ---------------------------------------------------------------- soil overlay (EAD)
def fetch_soil(cache: Path) -> dict:
    f = cache / "ead.json"
    if not f.exists():
        r = httpx.get(EAD_URL, params={"where": "1=1", "geometry": ",".join(map(str, BBOX)), "geometryType": "esriGeometryEnvelope", "inSR": 4326,
                                       "spatialRel": "esriSpatialRelIntersects", "outFields": "OBJECTID,CATEGORY,CATEGORYAR,RATING,CONFIDENCELEVEL",
                                       "outSR": 4326, "f": "geojson"}, timeout=120)
        r.raise_for_status()
        f.write_text(r.text)
    return json.loads(f.read_text())


def soil_short(cat: str) -> str:
    c = (cat or "").lower()
    for k, v in (("very strongly", "very_strong"), ("strongly", "strong"), ("moderately", "moderate"), ("slightly", "slight"), ("non", "none")):
        if c.startswith(k):
            return v
    return "unknown"


def soil_features(ead: dict) -> list[dict]:
    out = []
    for ft in ead["features"]:
        g = shape(ft["geometry"]).simplify(0.0012, preserve_topology=True)
        if g.is_empty:
            continue
        out.append({"type": "Feature", "geometry": json.loads(json.dumps(mapping(g), default=float)),
                    "properties": {"c": soil_short(ft["properties"].get("CATEGORY")), "label": ft["properties"].get("CATEGORY")}})
    return out


# ---------------------------------------------------------------- main
def r5(g, nd=5):
    def rr(c):
        return [rr(x) for x in c] if isinstance(c[0], (list, tuple)) else [round(c[0], nd), round(c[1], nd)]
    m = mapping(g)
    return {"type": m["type"], "coordinates": rr(m["coordinates"])}


def reanalyse() -> int:
    """Re-run analyse() on the saved per-block series (same satellite numbers, new statistics) and rewrite the summary files."""
    bj = json.loads((OUT / "blocks.json").read_text())
    before = {k: 0 for k in ("normal", "flag", "unknown")}
    dropped_total = 0
    for f in bj["features"]:
        before[f["properties"]["status"]] += 1
        path = OUT / "block" / f"{f['properties']['id']}.json"
        rec = json.loads(path.read_text())
        rec["series"], dropped = qa(rec["series"])
        dropped_total += dropped
        cur = analyse(rec["series"])
        rec["current"] = cur
        path.write_text(json.dumps(rec, separators=(",", ":")))
        pr = f["properties"]
        pr.update({"status": cur.get("status", "unknown"), "ndvi": cur.get("ndvi"), "ndmi": cur.get("ndmi"), "si": cur.get("si"), "ndre": cur.get("ndre"),
                   "nb": cur.get("ndvi_baseline"), "z": cur.get("z"), "pass": cur.get("last_satellite_pass"), "flags": cur.get("deviation_flags", [])})
    (OUT / "blocks.json").write_text(json.dumps(bj, separators=(",", ":")))
    counts = {k: sum(1 for f in bj["features"] if f["properties"]["status"] == k) for k in ("normal", "flag", "unknown")}
    meta = json.loads((OUT / "meta.json").read_text())
    meta["status_counts"] = counts
    meta["rules"]["min_spread"] = MIN_SPREAD
    meta["rules"]["valid_range"] = VALID_RANGE
    meta["rules"]["out_of_range_dropped"] = dropped_total
    (OUT / "meta.json").write_text(json.dumps(meta, indent=1))
    print("before", before, "after", counts, "| out-of-range index values dropped:", dropped_total)
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=str(ROOT / ".cache" / "dash"))
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--workers", type=int, default=12)
    ap.add_argument("--cached-only", action="store_true", help="use only observations already cached (for a quick preview)")
    ap.add_argument("--reanalyse", action="store_true", help="recompute z-scores, flags and statuses from the series already in site/dash/block/ (no download)")
    args = ap.parse_args()
    if args.reanalyse:
        return reanalyse()
    cache = Path(args.cache)
    cache.mkdir(parents=True, exist_ok=True)

    blocks = load_blocks(cache / "moccae")
    if args.limit:
        blocks = blocks.head(args.limit)
    print(f"{len(blocks)} palm blocks (>= {MIN_HA} ha) in the area", flush=True)

    soil = fetch_soil(cache)
    sf = soil_features(soil)
    soil_polys = [(shape(f["geometry"]), f["properties"]) for f in sf]
    print(f"soil survey polygons: {len(sf)}", flush=True)

    items = select_dates(collect_items(cache))
    print(f"{len(items)} dates with scenes", flush=True)
    series = run_satellite(blocks, items, cache, args.workers, args.cached_only)
    wx = weekly_weather(blocks, cache)

    (OUT / "block").mkdir(parents=True, exist_ok=True)
    feats = []
    for _, row in blocks.iterrows():
        bid = row["id"]
        ser, _ = qa(series.get(bid, []))
        cur = analyse(ser)
        c = row.geometry.representative_point()
        cell = wx.get(f"{round(c.x, 1)},{round(c.y, 1)}", {})
        # the soil survey category with the largest overlap with this block (reference only)
        best, best_a = None, 0.0
        for g, p in soil_polys:
            if g.intersects(row.geometry):
                a = g.intersection(row.geometry).area
                if a > best_a:
                    best, best_a = p, a
        soil_cat = best["c"] if best else None
        # series for the chart: this year's line plus the same-season values of the baseline years
        pts = []
        for o in ser:
            et, rain = week_sum(cell, o["date"])
            pts.append({**o, "et0": et, "rain": rain})
        rec = {"id": bid, "area_ha": round(float(row.area_ha), 1), "centroid": [round(c.x, 4), round(c.y, 4)],
               "series": pts, "current": cur,
               "soil": {"category": soil_cat, "source": "EAD Abu Dhabi Soil Survey, SoilSalinity0_50cm"}}
        (OUT / "block" / f"{bid}.json").write_text(json.dumps(rec, separators=(",", ":")))
        feats.append({"type": "Feature", "geometry": r5(row.geometry.simplify(0.00003, preserve_topology=True)),
                      "properties": {"id": bid, "ha": rec["area_ha"], "status": cur.get("status", "unknown"), "soil": soil_cat,
                                     "ndvi": cur.get("ndvi"), "ndmi": cur.get("ndmi"), "si": cur.get("si"), "ndre": cur.get("ndre"),
                                     "nb": cur.get("ndvi_baseline"), "z": cur.get("z"), "pass": cur.get("last_satellite_pass"), "flags": cur.get("deviation_flags", [])}})
    (OUT / "blocks.json").write_text(json.dumps({"type": "FeatureCollection", "features": feats}, separators=(",", ":")))
    (OUT / "soil.json").write_text(json.dumps({"type": "FeatureCollection", "features": [{**f, "geometry": r5(shape(f["geometry"]), 4)} for f in sf]}, separators=(",", ":")))
    counts = {k: sum(1 for f in feats if f["properties"]["status"] == k) for k in ("normal", "flag", "unknown")}
    meta = {"built": date.today().isoformat(), "bbox": BBOX, "blocks": len(feats), "status_counts": counts,
            "boundary": {"source": "MOCCAE palm plantation polygons (UAE), via NYU Spatial Data Repository", "downloaded": "2018-12", "note": "boundary download date, not a survey date"},
            "soil": {"source": "Environment Agency Abu Dhabi, Abu Dhabi Soil Survey, SoilSalinity0_50cm (OpenData)", "date": None,
                     "note": "survey date is not given in the dataset; historical field survey, not a current reading"},
            "satellite": {"source": "Copernicus Sentinel-2 L2A via Earth Search (AWS)", "dates": sorted(items)[-1], "indices": list(INDEX_KEYS)},
            "rules": {"min_clear": MIN_CLEAR, "baseline_years": list(BASE_YEARS), "window_days": 15, "flag": "2 consecutive z <= -1.5 (BUILD_SPEC 4.6)", "min_spread": MIN_SPREAD},
            "weather": "Open-Meteo archive (weekly ET0 and rain)"}
    (OUT / "meta.json").write_text(json.dumps(meta, indent=1))
    print(json.dumps(meta["status_counts"]), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
