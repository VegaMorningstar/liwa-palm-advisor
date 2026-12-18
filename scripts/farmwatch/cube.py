"""Step 1. Ten years of Sentinel-2 over every field in Liwa, on the satellite's own pixel grid.

Two tiles, 39QYF and 39QZF, cover the whole study area in one projection (UTM 39N), so nothing is reprojected or
resampled: red and near-infrared are the 20 m averages stored in the files, SWIR and the scene classes are native 20 m.
Only pixels that were green in some winter since 2017 (plus a sample of bare sand for quality control) are kept.

    python scripts/farmwatch/cube.py scenes     choose the scenes
    python scripts/farmwatch/cube.py winters    one clear winter mosaic per year -> where was it ever green?
    python scripts/farmwatch/cube.py pixels     the pixel time series (resumable)

Data: Copernicus Sentinel-2 L2A from Earth Search on AWS (no account). Cache: .cache/farmwatch/
"""
from __future__ import annotations

import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("GDAL_HTTP_MAX_RETRY", "5")
os.environ.setdefault("GDAL_HTTP_RETRY_DELAY", "2")
os.environ.setdefault("GDAL_HTTP_TIMEOUT", "60")

import httpx  # noqa: E402
import numpy as np  # noqa: E402
import rasterio  # noqa: E402
from pyproj import Transformer  # noqa: E402
from rasterio.transform import from_origin  # noqa: E402
from rasterio.windows import Window  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / ".cache" / "farmwatch"
STAC = "https://earth-search.aws.element84.com/v1/search"
TILES = ("39QYF", "39QZF")
BBOX = (53.25, 22.80, 54.40, 23.45)
CRS = 32639
RES, CELL, SIDE = 20, 512, 5490
FIRST_YEAR = 2017
GREEN = 0.13            # SAVI above this is green ground: four noise widths above the dunes here (about 0.08 +/- 0.012)
SAND_RED = 0.42         # red reflectance of the dunes here: 0.40 in winter to 0.45 in June to August (see offset_from_sand)
WORKERS = 32

# One output grid for both tiles: the tiles' own 20 m grid (their corners are whole multiples of 20 m apart).
_x, _y = Transformer.from_crs(4326, CRS, always_xy=True).transform([BBOX[0], BBOX[0], BBOX[2], BBOX[2]], [BBOX[1], BBOX[3], BBOX[1], BBOX[3]])
X0, Y1 = int(min(_x) // RES * RES), int(-(-max(_y) // RES) * RES)
W, H = int((max(_x) - X0) // RES) + 1, int((Y1 - min(_y)) // RES) + 1
TRANSFORM = from_origin(X0, Y1, RES, RES)


def first_survey(name: str) -> np.ndarray:
    """"planted", "not_farmed" (gravel, towns) or "ever" green, on the 20 m grid, from the first survey of December 2026: green ground
    traced at 20 m, its time series read, and every kind of it checked by eye. Later steps refine it."""
    return np.unpackbits(np.load(ROOT / "data" / "farmwatch" / "first_survey.npz")[name], count=H * W).reshape(H, W).astype(bool)


def query(tile: str, start: str, end: str, cloud: float = 20) -> list[dict]:
    body = {"collections": ["sentinel-2-l2a"], "datetime": f"{start}T00:00:00Z/{end}T23:59:59Z", "limit": 100,
            "query": {"grid:code": {"eq": f"MGRS-{tile}"}, "eo:cloud_cover": {"lt": cloud}}}
    out = []
    while True:
        r = httpx.post(STAC, json=body, timeout=90)
        r.raise_for_status()
        j = r.json()
        out += j["features"]
        nxt = next((x for x in j.get("links", []) if x["rel"] == "next"), None)
        if not nxt:
            return out
        body = {**body, **nxt.get("body", {})}


def slim(it: dict) -> dict:
    p = it["properties"]
    a = it["assets"]

    def band(k):
        m = (a[k].get("raster:bands") or [{}])[0]
        return {"href": a[k]["href"], "scale": m.get("scale", 1e-4), "offset": m.get("offset", 0.0)}
    return {"id": it["id"], "tile": p["grid:code"][5:], "date": p["datetime"][:10], "cloud": p["eo:cloud_cover"],
            "nodata": p.get("s2:nodata_pixel_percentage", 0), "baseline": p.get("s2:processing_baseline"), "platform": p.get("platform"),
            "offset_applied": p.get("earthsearch:boa_offset_applied"), "sun_el": p.get("view:sun_elevation"),
            "bands": {k: band(k) for k in ("red", "nir", "swir16", "scl")}}


def scenes() -> dict:
    """The clearest full-coverage scene of every second month since 2017 (February, April, June, August), and the four
    clearest from 1 October to mid-December of every year: those weeks decide this season's status, so each year gets a
    close look at them, and the current season the closest."""
    keep = {}
    today = date.today().isoformat()
    for tile in TILES:
        best: dict[str, dict] = {}
        for y in range(FIRST_YEAR, date.today().year + 1):
            for it in query(tile, f"{y}-01-01", min(f"{y}-12-31", today)):
                s = slim(it)
                if s["nodata"] > 10:       # only the orbit that sees the whole tile: same viewing angle every time
                    continue
                old = best.get(s["date"])
                if not old or (s["baseline"], s["id"]) > (old["baseline"], old["id"]):
                    best[s["date"]] = s
        months, dense = {}, {}
        have = {f.name[:10] for f in (CACHE / "px").glob(f"*_{tile}.npz")}       # already downloaded: always kept
        for d, s in sorted(best.items()):
            m = d[:7]
            if int(d[5:7]) in (2, 4, 6, 8) and (m not in months or s["cloud"] < months[m]["cloud"]):
                months[m] = s
            if "10-01" <= d[5:] <= "12-20":
                dense.setdefault(d[:4], []).append(s)
        chosen = {s["date"]: s for s in months.values()}
        for y, ss in dense.items():
            n = 10 if y == str(date.today().year) else 4
            chosen |= {s["date"]: s for s in sorted(ss, key=lambda s: s["cloud"])[:n]}
        chosen |= {d: best[d] for d in have if d in best}
        chosen[max(best)] = best[max(best)]
        keep[tile] = [chosen[d] for d in sorted(chosen)]
        print(tile, len(best), "usable scenes,", len(keep[tile]), "chosen,", keep[tile][0]["date"], "to", keep[tile][-1]["date"], flush=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    (CACHE / "scenes.json").write_text(json.dumps(keep, indent=1))
    return keep


def tile_offset(tile_origin: tuple[float, float]) -> tuple[int, int]:
    """Row and column of the tile's corner in the output grid."""
    return round((Y1 - tile_origin[1]) / RES), round((tile_origin[0] - X0) / RES)


_open = threading.local()


def read_cell(href: str, band: str, r: int, c: int) -> np.ndarray:
    """One 512 x 512 block. Each thread keeps the few files of the current scene open, so a file's header is read once."""
    kw = {"overview_level": 0} if band in ("red", "nir") else {}
    held = _open.__dict__.setdefault("files", {})
    for attempt in range(4):
        try:
            if href not in held:
                while len(held) >= 4:
                    held.pop(next(iter(held))).close()
                held[href] = rasterio.open(href, **kw)
            src = held[href]
            if src.width != SIDE or src.crs.to_epsg() != CRS:
                raise ValueError(f"unexpected grid {src.width} {src.crs} in {href}")
            return src.read(1, window=Window(c * CELL, r * CELL, min(CELL, SIDE - c * CELL), min(CELL, SIDE - r * CELL)))
        except rasterio.errors.RasterioIOError:
            held.pop(href, None)
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)
    raise AssertionError


_origins: dict[str, tuple[float, float]] = {}


def origin(scene: dict) -> tuple[float, float]:
    if scene["tile"] not in _origins:
        with rasterio.open(scene["bands"]["scl"]["href"]) as src:
            _origins[scene["tile"]] = (src.transform.c, src.transform.f)
    return _origins[scene["tile"]]


def cells_needed(scene: dict, want: np.ndarray) -> list[tuple[int, int, slice, slice, slice, slice]]:
    """The file blocks that hold wanted pixels, with where they land in the output grid."""
    oy, ox = tile_offset(origin(scene))
    out = []
    n = -(-SIDE // CELL)
    for r in range(n):
        for c in range(n):
            y0, x0 = oy + r * CELL, ox + c * CELL
            y1, x1 = min(oy + SIDE, y0 + CELL), min(ox + SIDE, x0 + CELL)
            a0, b0, a1, b1 = max(y0, 0), max(x0, 0), min(y1, H), min(x1, W)
            if a0 < a1 and b0 < b1 and want[a0:a1, b0:b1].any():
                out.append((r, c, slice(a0, a1), slice(b0, b1), slice(a0 - y0, a1 - y0), slice(b0 - x0, b1 - x0)))
    return out


def load(scene: dict, bands: tuple[str, ...], want: np.ndarray, pool: ThreadPoolExecutor) -> dict[str, np.ndarray]:
    out = {b: np.zeros((H, W), "uint8" if b == "scl" else "uint16") for b in bands}
    cells = cells_needed(scene, want)

    def job(a):
        b, (r, c, ys, xs, sy, sx) = a
        out[b][ys, xs] = read_cell(scene["bands"][b]["href"], b, r, c)[sy, sx]
    list(pool.map(job, [(b, cell) for b in bands for cell in cells]))
    return out


def offset_from_sand(red: np.ndarray, scl: np.ndarray) -> float:
    """0 or -0.1: the offset that still has to be applied to this scene, judged by the desert itself.

    Since 2022 ESA stores reflectance + 0.1. The archive has already removed that 0.1 from most scenes, yet the metadata
    of every scene still says "subtract 0.1", and the flag that should tell them apart (boa_offset_applied) is wrong for
    some. Liwa's dunes do not change: bare ground here reflects 0.40 to 0.45 in red in every year, so a scene whose sand
    reads 0.50 still carries the offset and one that reads 0.40 does not."""
    sand = float(np.median(red[(scl == 5) & (red > 0)])) * 1e-4
    off = min((0.0, -0.1), key=lambda o: abs(sand + o - SAND_RED))
    if abs(sand + off - SAND_RED) > 0.06:
        raise ValueError(f"bare ground reads {sand:.3f} in red: neither offset explains it")
    return off


def refl(dn: np.ndarray, offset: float) -> np.ndarray:
    return np.where(dn > 0, dn.astype("float32") * 1e-4 + offset, np.nan)


def winters() -> None:
    keep = json.loads((CACHE / "scenes.json").read_text())
    allpix = np.ones((H, W), bool)
    with ThreadPoolExecutor(WORKERS) as pool:
        for y in range(FIRST_YEAR, date.today().year + 1):
            f = CACHE / f"winter_{y}.npz"
            if f.exists():
                continue
            layers = []
            for tile in TILES:
                ss = sorted((s for s in keep[tile] if f"{y}-10-01" <= s["date"] <= f"{y}-12-20"), key=lambda s: s["cloud"])[:2]
                for s in ss:
                    d = load(s, ("red", "nir", "scl"), allpix, pool)
                    off = offset_from_sand(d["red"], d["scl"])
                    red, nir = refl(d["red"], off), refl(d["nir"], off)
                    sv = 1.5 * (nir - red) / (nir + red + 0.5)
                    sv[~np.isin(d["scl"], (4, 5))] = np.nan
                    layers.append(sv)
                    print(y, s["date"], tile, "offset", off, "median SAVI", round(float(np.nanmedian(sv)), 3), flush=True)
            # lower of the two dates: a haze or cloud edge can add green by mistake, never in two scenes at one place
            with np.errstate(all="ignore"):
                import warnings
                warnings.simplefilter("ignore")
                np.savez_compressed(f, savi=np.nanmin(np.stack(layers), axis=0).astype("float32"))


def farmland() -> dict[str, np.ndarray]:
    """Ever-green pixels, grown by one pixel, and a sample of bare sand well away from them."""
    from scipy import ndimage as nd
    stack = np.stack([np.load(CACHE / f"winter_{y}.npz")["savi"] for y in range(FIRST_YEAR, date.today().year + 1)])
    green = np.nan_to_num(stack, nan=-1) >= GREEN
    ever = green.any(0)
    ever = nd.binary_opening(nd.binary_closing(ever, np.ones((3, 3))), np.ones((2, 2)))
    near = nd.binary_dilation(ever, np.ones((3, 3)))
    far = ~nd.binary_dilation(ever, np.ones((3, 3)), iterations=15)
    sand = far & (np.nanmax(np.nan_to_num(stack, nan=-1), axis=0) < 0.10)
    rng = np.random.default_rng(7)
    pick = np.zeros_like(sand)
    # sand only inside file blocks that are read anyway: near fields, so it costs no extra download
    idx = np.flatnonzero(sand & nd.binary_dilation(ever[::16, ::16], iterations=3).repeat(16, 0).repeat(16, 1)[:H, :W])
    pick.flat[rng.choice(idx, min(40000, idx.size), replace=False)] = True
    return {"farm": near, "sand": pick, "ever": ever}


def pixels() -> None:
    keep = json.loads((CACHE / "scenes.json").read_text())
    mf = CACHE / "mask.npz"
    if not mf.exists():
        np.savez_compressed(mf, **farmland())
    m = np.load(mf)
    want = m["farm"]
    take = np.flatnonzero(m["farm"] | m["sand"])
    print("farm pixels", int(m["farm"].sum()), "sand", int(m["sand"].sum()), flush=True)
    (CACHE / "px").mkdir(exist_ok=True)
    todo = [s for t in TILES for s in keep[t] if not (CACHE / "px" / f"{s['date']}_{s['tile']}.npz").exists()]
    todo.sort(key=lambda s: (s["date"][5:7] not in ("10", "11", "12"), s["date"]))       # the season that matters first
    if len(sys.argv) > 2:           # "0/3", "1/3", "2/3": share the work between processes
        k, n = map(int, sys.argv[2].split("/"))
        todo = todo[k::n]
    t0 = time.time()
    with ThreadPoolExecutor(WORKERS) as pool:
        for i, s in enumerate(todo, 1):
            try:
                if not all(b["href"].startswith("https") for b in s["bands"].values()):
                    raise rasterio.errors.RasterioIOError("not in the free archive")
                d = load(s, ("red", "nir", "swir16", "scl"), want, pool)
            except rasterio.errors.RasterioIOError as e:        # a few old scenes are listed but their files are gone
                print(f"{i}/{len(todo)} {s['date']} {s['tile']}  SKIPPED: {str(e)[:120]}", flush=True)
                continue
            part = CACHE / "px" / f"{s['date']}_{s['tile']}.part.npz"          # written, then renamed: a stopped run leaves no half file
            np.savez_compressed(part, **{b: a.flat[take] for b, a in d.items()})
            part.replace(CACHE / "px" / f"{s['date']}_{s['tile']}.npz")
            print(f"{i}/{len(todo)} {s['date']} {s['tile']}  {(time.time() - t0) / i:.0f} s each", flush=True)


if __name__ == "__main__":
    {"scenes": scenes, "winters": winters, "pixels": pixels}[sys.argv[1]]()
