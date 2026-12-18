"""How hot is each field, compared with the open sand around it? Landsat 8 and 9 surface temperature.

A palm that drinks cools itself; one that is short of water warms up, sometimes before it loses colour. So the number kept
is "cooling": the temperature of bare sand in the same picture minus the temperature of the field. Comparing with sand in
the same picture removes the weather of that day.

    python scripts/farmwatch/thermal.py       ->  .cache/farmwatch/thermal.npz

Data: Landsat Collection 2 Level-2 surface temperature (U.S. Geological Survey), read through Microsoft's Planetary
Computer without an account. The sensor measures 100 m squares, so fields under 3 ha are left empty: they would mostly
show their neighbours.
"""
from __future__ import annotations

import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("GDAL_HTTP_MAX_RETRY", "5")
os.environ.setdefault("GDAL_HTTP_RETRY_DELAY", "2")

import httpx  # noqa: E402
import numpy as np  # noqa: E402
import rasterio  # noqa: E402
from cube import BBOX, CACHE, CRS, TRANSFORM, H, W  # noqa: E402
from rasterio.enums import Resampling  # noqa: E402
from rasterio.vrt import WarpedVRT  # noqa: E402
from scipy import ndimage as nd  # noqa: E402

API = "https://planetarycomputer.microsoft.com/api"
SCALE, OFFSET = 0.00341802, 149.0          # kelvin, Landsat Collection 2 Level-2 product guide
CLOUDY = 0b11110                           # qa_pixel bits 1-4: dilated cloud, cirrus, cloud, cloud shadow
MIN_HA = 3.0


def search(y: int) -> list[dict]:
    r = httpx.post(f"{API}/stac/v1/search", timeout=90, json={
        "collections": ["landsat-c2-l2"], "bbox": list(BBOX), "datetime": f"{y}-01-01/{y}-12-31", "limit": 200,
        "query": {"eo:cloud_cover": {"lt": 15}, "platform": {"in": ["landsat-8", "landsat-9"]}, "landsat:wrs_row": {"eq": "044"}}})
    r.raise_for_status()
    return r.json()["features"]


def choose() -> list[dict]:
    """For each of the two overlapping paths: the clearest picture of every second month, and two from October to December."""
    out = []
    for y in range(2017, date.today().year + 1):
        best: dict[tuple, list] = {}
        for f in search(y):
            p = f["properties"]
            if "lwir11" not in f["assets"]:
                continue
            m = int(p["datetime"][5:7])
            key = (p["landsat:wrs_path"], "season" if m >= 10 else m if m % 2 == 0 else None)
            if key[1]:
                best.setdefault(key, []).append(f)
        for (_, k), fs in best.items():
            out += sorted(fs, key=lambda f: f["properties"]["eo:cloud_cover"])[: 3 if k == "season" else 1]
    return sorted(out, key=lambda f: f["properties"]["datetime"])


def main() -> None:
    from shapely.geometry import box, shape
    fields = json.loads((CACHE / "fields.geojson").read_text())["features"]
    ha = np.array([f["properties"]["ha"] for f in fields])
    lab = np.load(CACHE / "labels.npy")
    sand = np.load(CACHE / "mask.npz")["sand"]
    inner = np.where(nd.binary_erosion(lab > 0, np.ones((3, 3))), lab, 0)        # edge pixels are half desert
    idx = np.arange(1, len(fields) + 1)
    n_in = np.bincount(inner.ravel(), minlength=len(fields) + 1)[1:]
    token = httpx.get(f"{API}/sas/v1/token/landsat-c2-l2", timeout=60).json()["token"]
    part = CACHE / "thermal_parts"
    part.mkdir(exist_ok=True)
    todo = choose()
    print(len(todo), "pictures", flush=True)

    def one(f: dict) -> None:
        out = part / f"{f['id']}.npz"
        if out.exists():
            return
        if shape(f["geometry"]).intersection(box(*BBOX)).area / box(*BBOX).area < 0.3:
            return
        bands = {}
        for k in ("lwir11", "qa_pixel"):
            with rasterio.open(f"{f['assets'][k]['href']}?{token}") as src, WarpedVRT(
                    src, crs=CRS, transform=TRANSFORM, width=W, height=H, resampling=Resampling.bilinear if k == "lwir11" else Resampling.nearest) as v:
                bands[k] = v.read(1)
        t = bands["lwir11"].astype("float32") * SCALE + OFFSET - 273.15
        t[(bands["lwir11"] == 0) | ((bands["qa_pixel"] & CLOUDY) > 0) | (bands["qa_pixel"] == 1)] = np.nan
        ok = np.isfinite(t)
        s = t[sand & ok]
        if s.size < 2000:
            return
        use = ok & (inner > 0)
        seen = np.bincount(inner[use], minlength=len(fields) + 1)[1:]
        mean = np.where(seen >= 0.8 * np.maximum(n_in, 1), nd.mean(t[use], inner[use], idx), np.nan)
        # sand itself is warmer in the open dunes than beside the oasis: compare with the sand nearest to each side
        yy, xx = np.nonzero(sand & ok)
        cols = np.linspace(0, W, 9)
        ref = np.array([np.median(t[yy, xx][(xx >= a) & (xx < b)]) if ((xx >= a) & (xx < b)).sum() > 100 else np.nan for a, b in zip(cols, cols[1:])])
        cx = np.array([c[1] if c == c else np.nan for c in nd.center_of_mass(lab > 0, lab, idx)]) if False else np.array([np.nan if s is None else (s[1].start + s[1].stop) / 2 for s in nd.find_objects(lab, len(fields))])
        local = ref[np.clip(np.digitize(cx, cols) - 1, 0, 7)]
        np.savez_compressed(out, cool=(local - mean).astype("float32"), sand=np.float32(np.median(s)), date=f["properties"]["datetime"][:10], path=f["properties"]["landsat:wrs_path"])
        print(f["id"], "sand", round(float(np.median(s)), 1), "field cooling median", round(float(np.nanmedian(local - mean)), 2), flush=True)

    with ThreadPoolExecutor(int(sys.argv[1]) if len(sys.argv) > 1 else 6) as ex:
        for fu in [ex.submit(one, f) for f in todo]:
            try:
                fu.result()
            except Exception as e:  # noqa: BLE001  one missing file must not stop the run
                print("skipped:", str(e)[:120], flush=True)
    ps = sorted(part.glob("*.npz"), key=lambda p: str(np.load(p)["date"]))
    d = [np.load(p) for p in ps]
    cool = np.stack([x["cool"] for x in d], 1)
    cool[(ha < MIN_HA) | (n_in < 20)] = np.nan
    np.savez_compressed(CACHE / "thermal.npz", cool=cool, dates=np.array([str(x["date"]) for x in d]), path=np.array([str(x["path"]) for x in d]), sand=np.array([float(x["sand"]) for x in d]))
    print(len(ps), "pictures kept; fields with a value:", int(np.isfinite(cool).any(1).sum()))


if __name__ == "__main__":
    main()
