"""Build the Liwa map layers from free, open data (no accounts needed).

Layers (XYZ tiles in site/maps/liwa/<layer>/{z}/{x}/{y}.<ext>, web-mercator):
  satellite   Sentinel-2 L2A true colour, median of the clearest dates (Nov-Dec 2026), 20 m
  vegetation  SAVI median, same dates; shown where SAVI >= VEG_MIN
  change      SAVI(2026) - SAVI(2019), same season (Nov-Dec), median of the clearest dates each year
  terrain     Copernicus DEM GLO-30, Terrarium-encoded PNG (MapLibre raster-dem)
plus site/maps/liwa/meta.json (dates, thresholds, area-level totals, credits).

Shows vegetation (mostly palms, also other crops, forage and trees), never soil salt.
Extent chosen from a vegetation scan of the wider area (see DECISIONS.md), not from farm locations.

    python scripts/maps/build_liwa_map.py [--cache DIR]
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from datetime import date
from pathlib import Path

import httpx
import numpy as np
import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.merge import merge
from rasterio.warp import transform_bounds
from rasterio.vrt import WarpedVRT

sys.path.insert(0, str(Path(__file__).parent))
import s2  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "site" / "maps" / "liwa"
BBOX = (53.25, 22.80, 54.40, 23.45)          # lon/lat; from the vegetation scan
ZMIN, ZMAX = 8, 13                            # z13 ~ 17.6 m ground pixel at 23 N
DEM_ZMAX = 11
N_DATES = 4                                   # clearest dates per period for the median
MIN_BASELINE = "05.00"                        # same processing in both years (see DECISIONS: 2018 00.01 vs 05.00 differ ~2x in green area)
VEG_MIN = 0.15                                # design parameter: SAVI at or above = vegetated
CHANGE_MIN = 0.08                             # design parameter: |dSAVI| shown as change
PERIODS = {"now": ("2026-11-01", "2026-12-10"), "then": ("2019-11-01", "2019-12-10")}
DEM_TILES = ["N22_00_E053_00", "N22_00_E054_00", "N23_00_E053_00", "N23_00_E054_00"]
DEM_URL = "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_{t}_DEM/Copernicus_DSM_COG_10_{t}_DEM.tif"
R = 6378137.0
ORIGIN = math.pi * R


# ---------------- tile math ----------------
def lonlat_to_tile(lon, lat, z):
    n = 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def tile_bounds(x, y, z):
    size = 2 * ORIGIN / 2 ** z
    return (-ORIGIN + x * size, ORIGIN - (y + 1) * size, -ORIGIN + (x + 1) * size, ORIGIN - y * size)


def tile_range(z):
    x0, y0 = lonlat_to_tile(BBOX[0], BBOX[3], z)
    x1, y1 = lonlat_to_tile(BBOX[2], BBOX[1], z)
    return int(x0), int(y0), int(x1), int(y1)


# ---------------- Sentinel-2 ----------------
def composite(period, transform, w, h, cache: Path):
    start, end = PERIODS[period]
    by = s2.search(BBOX, start, end, max_cloud=1.0)
    by = {d: [f for f in its if f["properties"].get("s2:processing_baseline", "00.00") >= MIN_BASELINE] for d, its in by.items()}
    by = {d: its for d, its in by.items() if its}
    # Candidate days: full coverage of the area (every MGRS tile). Screen each with a quick 80 m look:
    # a day whose green area is under half the median of the candidates is dropped (dust or haze; seen 2026-11-08).
    full = max(len(v) for v in by.values())
    cands = sorted((d, its) for d, its in by.items() if len(its) == full)
    from rasterio.warp import transform_bounds as tb
    T80, w80, h80 = s2.grid(tb("EPSG:4326", "EPSG:3857", *BBOX), 80)
    px80 = (80 * math.cos(math.radians((BBOX[1] + BBOX[3]) / 2))) ** 2 / 1e6
    day_km2 = {}
    for d, its in cands:
        sv80 = s2.savi(s2.read_band(its, "nir", T80, w80, h80, 2), s2.read_band(its, "red", T80, w80, h80, 2))
        day_km2[d] = round(float(np.nansum(sv80 >= VEG_MIN) * px80), 1)
    med = float(np.median(list(day_km2.values())))
    kept = [(d, its) for d, its in cands if day_km2[d] >= 0.5 * med]
    dropped = sorted(set(day_km2) - {d for d, _ in kept})
    print(f"{period}: per-day green km2 (80 m) {day_km2}; dropped {dropped}", flush=True)
    # Then the clearest N of the kept days; per-pixel median across them.
    ranked = sorted(kept, key=lambda kv: np.mean([f["properties"]["eo:cloud_cover"] for f in kv[1]]))
    dates = sorted(ranked[:N_DATES])
    if len(dates) < 2:
        raise SystemExit(f"{period}: fewer than 2 usable full-coverage days")
    tiles = sorted({f["properties"]["grid:code"].replace("MGRS-", "") for _, its in dates for f in its})
    print(f"{period}: tiles {tiles}, dates {[d for d, _ in dates]}", flush=True)
    meta = {"dates": [d for d, _ in dates], "mgrs_tiles": tiles, "day_green_km2_80m": day_km2, "dropped_days": dropped,
            "items": [i["id"] for _, its in dates for i in its],
            "processing_baselines": sorted({i["properties"].get("s2:processing_baseline", "?") for _, its in dates for i in its})}
    key = cache / f"s2_{period}_{'_'.join(meta['dates'])}_{w}x{h}.npz"
    if key.exists():
        z = np.load(key)
        meta["min_looks"] = int(z["min_looks"])
        print(f"  cached {key.name}")
        return z["sv"].astype("float32"), (z["rgb"].astype("float32") if "rgb" in z else None), meta

    from concurrent.futures import ThreadPoolExecutor
    bands = ["red", "nir"] + (["green", "blue"] if period == "now" else [])
    jobs = {(d, b): (items, b) for d, items in dates for b in bands}
    with ThreadPoolExecutor(8) as ex:
        futs = {k: ex.submit(s2.read_band, items, b, transform, w, h, 0) for k, (items, b) in jobs.items()}
        got = {}
        for k, f in futs.items():
            got[k] = f.result()
            print(f"  {k[0]} {k[1]} read", flush=True)
    savis, rgb_stack = [], []
    for d, _ in dates:
        red, nir = got.pop((d, "red")), got.pop((d, "nir"))
        savis.append(s2.savi(nir, red).astype("float32"))
        if period == "now":
            rgb_stack.append(np.stack([red, got.pop((d, "green")), got.pop((d, "blue"))]).astype("float16"))
        del red, nir
    st = np.stack(savis)
    count = np.sum(~np.isnan(st), axis=0)
    with np.errstate(all="ignore"):
        sv = np.nanmedian(st, axis=0)
    sv[count < 2] = np.nan                     # need at least 2 clear looks per pixel
    del st, savis
    rgb = None
    if rgb_stack:
        with np.errstate(all="ignore"):
            rgb = np.nanmedian(np.stack(rgb_stack).astype("float32"), axis=0)
    meta["min_looks"] = int(count.min())
    cache.mkdir(parents=True, exist_ok=True)
    extra = {"rgb": rgb.astype("float16")} if rgb is not None else {}
    np.savez(key, sv=sv.astype("float16"), min_looks=count.min(), **extra)
    return sv, rgb, meta


def to_rgb8(rgb):
    # One stretch for all three bands keeps natural desert colours.
    lo, hi = np.nanpercentile(rgb, 0.5), np.nanpercentile(rgb, 99.7)
    v = np.clip((rgb - lo) / (hi - lo), 0, 1) ** (1 / 1.25)
    v = np.where(np.isnan(rgb).any(axis=0, keepdims=True), np.nan, v)   # no data in any band -> transparent
    return (v * 255).transpose(1, 2, 0).astype("float32")


def veg_rgba(sv):
    # Light to dark green with SAVI; transparent below VEG_MIN.
    t = np.clip(np.nan_to_num((sv - VEG_MIN) / (0.6 - VEG_MIN), nan=0), 0, 1)
    lo, hi = np.array([116, 196, 118]), np.array([0, 68, 27])   # ColorBrewer Greens 5-9
    rgb = (lo[None, None] + (hi - lo)[None, None] * t[..., None]).astype("uint8")
    a = np.where(np.nan_to_num(sv, nan=-1) >= VEG_MIN, 220, 0).astype("uint8")
    return np.dstack([rgb, a])


def change_rgba(now, then):
    # Colour-blind safe: loss orange, gain blue; strength = size of the change. Only where vegetated in either year.
    d = now - then
    veg = (np.nan_to_num(now, nan=-1) >= VEG_MIN) | (np.nan_to_num(then, nan=-1) >= VEG_MIN)
    show = veg & (np.abs(np.nan_to_num(d)) >= CHANGE_MIN)
    k = np.clip((np.abs(np.nan_to_num(d)) - CHANGE_MIN) / 0.3, 0, 1)[..., None]
    loss_lo, loss_hi = np.array([253, 184, 99]), np.array([179, 88, 6])
    gain_lo, gain_hi = np.array([146, 197, 222]), np.array([5, 48, 97])
    loss = loss_lo + (loss_hi - loss_lo) * k
    gain = gain_lo + (gain_hi - gain_lo) * k
    rgb = np.where((np.nan_to_num(d) < 0)[..., None], loss, gain).astype("uint8")
    a = np.where(show, 230, 0).astype("uint8")
    return np.dstack([rgb, a]), d, veg


def downsample(arr):
    """2x2 mean (ignores NaN); arrays are (h, w[, c])."""
    h, w = arr.shape[0] // 2 * 2, arr.shape[1] // 2 * 2
    a = arr[:h, :w].astype("float32")
    a = a.reshape(h // 2, 2, w // 2, 2, *a.shape[2:])
    with np.errstate(all="ignore"):
        return np.nanmean(a, axis=(1, 3))


def cut(arr, gx0, gy0, tx, ty):
    """The 256x256 piece of a level array for tile (tx, ty). The array's top-left pixel sits at global
    pixel (gx0, gy0) of that zoom, which need not be on a tile edge. Outside the array: NaN."""
    out = np.full((256, 256, *arr.shape[2:]), np.nan, dtype="float32")
    x, y = tx * 256 - gx0, ty * 256 - gy0
    sx0, sy0 = max(0, x), max(0, y)
    sx1, sy1 = min(arr.shape[1], x + 256), min(arr.shape[0], y + 256)
    if sx1 > sx0 and sy1 > sy0:
        out[sy0 - y:sy1 - y, sx0 - x:sx1 - x] = arr[sy0:sy1, sx0:sx1]
    return out


def write_tiles(layer, levels, render, ext, x0, y0):
    """levels[z] = the z13 grid (top-left = tile x0, y0) halved (ZMAX - z) times."""
    n = 0
    for z, arr in levels.items():
        k = ZMAX - z
        gx0, gy0 = (x0 * 256) >> k, (y0 * 256) >> k   # exact: 256 / 2**k is whole for k <= 8
        tx0, ty0, tx1, ty1 = tile_range(z)
        for tx in range(tx0, tx1 + 1):
            for ty in range(ty0, ty1 + 1):
                part = cut(arr, gx0, gy0, tx, ty)
                img = render(part)
                if img is None:                     # empty overlay tile: transparent, so the map gets no 404s
                    img = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
                p = OUT / layer / str(z) / str(tx) / f"{ty}.{ext}"
                p.parent.mkdir(parents=True, exist_ok=True)
                img.save(p, quality=72, method=6) if ext == "webp" else img.save(p, optimize=True)
                n += 1
    print(f"{layer}: {n} tiles")
    return n


# ---------------- DEM ----------------
def terrarium(h):
    """Heights (m) -> Terrarium RGB, as MapLibre decodes it: height = R*256 + G + B/256 - 32768."""
    val = np.nan_to_num(np.asarray(h, dtype="float64")) + 32768.0
    r = np.floor(val / 256)
    g = np.floor(val) - r * 256
    b = np.floor((val - np.floor(val)) * 256)
    return np.dstack([r, g, b]).astype("uint8")


def dem_tiles(cache: Path):
    cache.mkdir(parents=True, exist_ok=True)
    paths = []
    for t in DEM_TILES:
        p = cache / f"cop30_{t}.tif"
        if not p.exists():
            print("downloading DEM", t)
            with httpx.stream("GET", DEM_URL.format(t=t), timeout=300) as r:
                r.raise_for_status()
                with open(p, "wb") as f:
                    for chunk in r.iter_bytes(1 << 20):
                        f.write(chunk)
        paths.append(p)
    srcs = [rasterio.open(p) for p in paths]
    mosaic, transform = merge(srcs, bounds=(BBOX[0] - 0.2, BBOX[1] - 0.2, BBOX[2] + 0.2, BBOX[3] + 0.2))
    prof = srcs[0].profile | {"height": mosaic.shape[1], "width": mosaic.shape[2], "transform": transform, "driver": "GTiff", "count": 1}
    out = cache / "cop30_liwa.tif"
    with rasterio.open(out, "w", **prof) as dst:
        dst.write(mosaic)
    n = 0
    with rasterio.open(out) as src:
        # Height range inside the map extent only (the mosaic edge has a fill column of zeros).
        from rasterio.windows import from_bounds as win_from_bounds
        inner = src.read(1, window=win_from_bounds(*BBOX, src.transform))
        stats = {"min_m": round(float(inner.min()), 1), "max_m": round(float(inner.max()), 1)}
        for z in range(ZMIN, DEM_ZMAX + 1):
            tx0, ty0, tx1, ty1 = tile_range(z)
            for tx in range(tx0 - 1, tx1 + 2):
                for ty in range(ty0 - 1, ty1 + 2):
                    b = tile_bounds(tx, ty, z)
                    from rasterio.transform import from_bounds
                    with WarpedVRT(src, crs="EPSG:3857", transform=from_bounds(*b, 256, 256), width=256, height=256,
                                   resampling=Resampling.bilinear) as v:
                        h = v.read(1).astype("float64")
                    img = Image.fromarray(terrarium(h), "RGB")
                    p = OUT / "terrain" / str(z) / str(tx) / f"{ty}.png"
                    p.parent.mkdir(parents=True, exist_ok=True)
                    img.save(p, optimize=True)
                    n += 1
    print(f"terrain: {n} tiles, height {stats}")
    return stats


# ---------------- main ----------------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=str(ROOT / ".cache" / "maps"))
    ap.add_argument("--skip-dem", action="store_true")
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)

    # Target grid = the z13 tiles covering the extent, so cutting tiles is plain slicing.
    tx0, ty0, tx1, ty1 = tile_range(ZMAX)
    b = (tile_bounds(tx0, ty1, ZMAX)[0], tile_bounds(tx0, ty1, ZMAX)[1], tile_bounds(tx1, ty0, ZMAX)[2], tile_bounds(tx1, ty0, ZMAX)[3])
    w, h = (tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256
    from rasterio.transform import from_bounds
    T = from_bounds(*b, w, h)
    print(f"grid {w}x{h} px, z{ZMAX} tiles x {tx0}-{tx1}, y {ty0}-{ty1}")

    sv_now, rgb, m_now = composite("now", T, w, h, Path(a.cache))
    sv_then, _, m_then = composite("then", T, w, h, Path(a.cache))

    # Area-level totals for the text alternative (pixel area on the ground at this latitude).
    lat_c = (BBOX[1] + BBOX[3]) / 2
    px_km2 = ((b[2] - b[0]) / w * math.cos(math.radians(lat_c))) * ((b[3] - b[1]) / h * math.cos(math.radians(lat_c))) / 1e6
    rgba_c, d, veg_any = change_rgba(sv_now, sv_then)
    totals = {
        "pixel_km2": px_km2,
        "vegetated_km2_now": float(np.nansum(sv_now >= VEG_MIN) * px_km2),
        "vegetated_km2_then": float(np.nansum(sv_then >= VEG_MIN) * px_km2),
        "loss_km2": float(np.sum(veg_any & (np.nan_to_num(d) <= -CHANGE_MIN)) * px_km2),
        "gain_km2": float(np.sum(veg_any & (np.nan_to_num(d) >= CHANGE_MIN)) * px_km2),
    }
    print("totals", {k: round(v, 2) for k, v in totals.items()})
    # Close-up view centre: the z13 tile (about 4.5 km) with the largest vegetated share. Data-derived, no farm picked.
    vf = (np.nan_to_num(sv_now, nan=-1) >= VEG_MIN).reshape(h // 256, 256, w // 256, 256).mean(axis=(1, 3))
    iy, ix = np.unravel_index(np.argmax(vf), vf.shape)
    fx, fy = T * ((ix + 0.5) * 256, (iy + 0.5) * 256)
    flon, flat = transform_bounds("EPSG:3857", "EPSG:4326", fx, fy, fx, fy)[:2]
    focus = {"lon": round(flon, 4), "lat": round(flat, 4), "vegetated_share": round(float(vf[iy, ix]), 3)}
    print("focus", focus)

    # Pyramids: z13 full, lower zooms by 2x2 means of the values (colour applied after).
    def pyramid(arr):
        lv = {ZMAX: arr}
        for z in range(ZMAX - 1, ZMIN - 1, -1):
            lv[z] = downsample(lv[z + 1])
        return lv

    rgb8 = to_rgb8(rgb)
    del rgb
    # Padding outside the grid (NaN) becomes transparent.
    write_tiles("satellite", pyramid(rgb8), lambda p: Image.fromarray(
        np.dstack([np.nan_to_num(p).astype("uint8"), np.where(np.isnan(p[..., 0]), 0, 255).astype("uint8")]), "RGBA"), "webp", tx0, ty0)
    write_tiles("vegetation", pyramid(sv_now),
                lambda p: None if not np.any(np.nan_to_num(p, nan=-1) >= VEG_MIN) else Image.fromarray(veg_rgba(p), "RGBA"), "png", tx0, ty0)
    pn, pt = pyramid(sv_now), pyramid(sv_then)
    both = {z: np.dstack([pn[z], pt[z]]) for z in pn}
    write_tiles("change", both, lambda p: (lambda r: None if not r[..., 3].any() else Image.fromarray(r, "RGBA"))(change_rgba(p[..., 0], p[..., 1])[0]), "png", tx0, ty0)

    prev = json.loads((OUT / "meta.json").read_text()) if (OUT / "meta.json").exists() else {}
    dem = prev.get("dem") if a.skip_dem else dem_tiles(Path(a.cache))   # --skip-dem keeps the last height range

    meta = {
        "built": date.today().isoformat(), "bbox": BBOX, "zoom": [ZMIN, ZMAX], "dem_maxzoom": DEM_ZMAX,
        "now": m_now, "then": m_then, "veg_min_savi": VEG_MIN, "change_min_savi": CHANGE_MIN,
        "totals": totals, "focus": focus, "dem": dem,
        "method": "Sentinel-2 L2A (Earth Search, AWS). Reflectance from each item's scale/offset. SAVI (L=0.5) per date, "
                  "median of the clearest full-coverage dates per period. Same season (Nov-Dec) in both years. "
                  "Shows vegetation, not soil salt.",
        "credits": {
            "sentinel2": "Contains modified Copernicus Sentinel data 2019 and 2026 (wording to confirm against the Sentinel data legal notice).",
            "dem": "Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.",
        },
    }
    (OUT / "meta.json").write_text(json.dumps(meta, indent=1))
    print("wrote", OUT / "meta.json")


if __name__ == "__main__":
    main()
