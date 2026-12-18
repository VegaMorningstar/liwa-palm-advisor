"""Sentinel-2 L2A from Earth Search (AWS, no account): search, read, composite.

Reflectance = DN * scale + offset, with scale/offset read from EACH item's
raster:bands metadata (2018 scenes declare offset 0; 2019+ declare -0.1, the
processing-baseline 04.00 BOA offset). Never hard-coded.
WARNING: the archive has already removed that offset from most scenes while the metadata still declares it, so this
reader subtracts it twice there. Use scripts/farmwatch/cube.py, which decides from bare sand.
Data: Copernicus Sentinel data, free, full and open (Copernicus Sentinel data legal notice).
"""
from __future__ import annotations

import os
from collections import defaultdict

import httpx
import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("GDAL_HTTP_MULTIPLEX", "YES")
os.environ.setdefault("VSI_CACHE", "TRUE")
STAC = "https://earth-search.aws.element84.com/v1/search"
# Overview level -> resolution: base 10 m (red/green/blue/nir), level 0 = 20 m, 1 = 40 m, 2 = 80 m, 3 = 160 m.


def search(bbox, start, end, max_cloud=1.0):
    r = httpx.post(STAC, json={"collections": ["sentinel-2-l2a"], "bbox": bbox, "datetime": f"{start}T00:00:00Z/{end}T23:59:59Z",
                               "query": {"eo:cloud_cover": {"lt": max_cloud}}, "limit": 200}, timeout=60)
    r.raise_for_status()
    # Earth Search can hold several processings of one scene (e.g. S2A_39QYF_20181105_0_L2A and _1_L2A,
    # baselines 00.01 and 05.00). Keep only the newest processing per tile and date, so a mosaic never mixes them.
    best = {}
    for f in r.json()["features"]:
        p = f["properties"]
        key = (p.get("grid:code"), p["datetime"][:10])
        rank = (p.get("s2:processing_baseline", "00.00"), f["id"])
        if key not in best or rank > best[key][0]:
            best[key] = (rank, f)
    by = defaultdict(list)
    for (_, d), (_, f) in sorted(best.items(), key=lambda kv: kv[0][1] or ""):
        by[d].append(f)
    return by


def full_dates(by, tiles):
    """Dates where every MGRS tile is present, best (lowest mean cloud) first; one item per tile."""
    out = []
    for d, items in by.items():
        per = {}
        for it in items:
            t = it["properties"].get("grid:code", "").replace("MGRS-", "")
            if t in tiles and (t not in per or it["properties"]["eo:cloud_cover"] < per[t]["properties"]["eo:cloud_cover"]):
                per[t] = it
        if set(per) >= set(tiles):
            out.append((sum(i["properties"]["eo:cloud_cover"] for i in per.values()) / len(per), d, list(per.values())))
    return [(d, its) for _, d, its in sorted(out)]


def grid(bounds_3857, res):
    w = int(round((bounds_3857[2] - bounds_3857[0]) / res))
    h = int(round((bounds_3857[3] - bounds_3857[1]) / res))
    return from_bounds(*bounds_3857, w, h), w, h


def read_band(items, band, transform, w, h, ovr=None):
    """Mosaic one band from several items (one date) onto the target grid, as reflectance (NaN = no data)."""
    out = np.full((h, w), np.nan, dtype="float32")
    for it in items:
        a = it["assets"][band]
        meta = (a.get("raster:bands") or [{}])[0]
        scale, offset = meta.get("scale", 1e-4), meta.get("offset", 0.0)
        opts = {"overview_level": ovr} if ovr is not None else {}
        with rasterio.open(a["href"], **opts) as src, WarpedVRT(src, crs="EPSG:3857", transform=transform, width=w, height=h,
                                                                resampling=Resampling.average, nodata=0) as vrt:
            dn = vrt.read(1).astype("float32")
        refl = np.where(dn > 0, dn * scale + offset, np.nan)
        out = np.where(np.isnan(out), refl, out)
    return out


def savi(nir, red):
    """SAVI, L = 0.5 (Huete 1988), as in BUILD_SPEC section 3."""
    return 1.5 * (nir - red) / (nir + red + 0.5)
