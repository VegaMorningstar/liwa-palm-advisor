"""Step 2e. Where has anything grown since 2017, at 10 m: the line the field outlines should hug.

The traced fields were drawn on 20 m pictures, so their outer edge can run 10 to 30 m out into the sand. Sentinel-2's red and
near-infrared bands are recorded at 10 m. For four winters (2017, 2020, 2023 and this one) this takes the two
clearest scenes of each tile, keeps the lower of the two plant readings (SAVI) at each place (a haze can add green by mistake,
never in two scenes), and then the highest reading of the four winters: ground that was planted in any of those years, so a farm
that died in 2019 keeps its ground. refine.py trims a field where it reaches more than 15 m beyond any such ground.

    python scripts/farmwatch/green10.py    ->  .cache/farmwatch/green10.npz   (savi x 200 on the 10 m grid, 0 = no reading)
                                               the band files (about 6 GB) stay in .cache/farmwatch/s2_10m/ and can be deleted

Data: Copernicus Sentinel-2 L2A from Earth Search on AWS (no account). Offsets judged by the dunes (cube.offset_from_sand).
"""
from __future__ import annotations

import os
import warnings

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("GDAL_HTTP_MAX_RETRY", "5")
os.environ.setdefault("GDAL_HTTP_RETRY_DELAY", "2")

import numpy as np  # noqa: E402
import rasterio  # noqa: E402
from cube import CACHE, TILES, X0, Y1, H, W, offset_from_sand, query, refl, slim  # noqa: E402
from rasterio.windows import from_bounds  # noqa: E402

YEARS = (2017, 2020, 2023, 2026)
H10, W10 = H * 2, W * 2
OUT = CACHE / "green10.npz"


FILES = CACHE / "s2_10m"          # whole band files, downloaded in parallel (reading a remote file piece by piece is slow)


def fetch(hrefs: list[str]) -> None:
    import httpx
    from concurrent.futures import ThreadPoolExecutor
    FILES.mkdir(parents=True, exist_ok=True)

    def one(h):
        f = local(h)
        if f.exists():
            return
        tmp = f.with_suffix(".part")
        with httpx.stream("GET", h, timeout=600, follow_redirects=True) as r, open(tmp, "wb") as fh:
            r.raise_for_status()
            for c in r.iter_bytes(1 << 20):
                fh.write(c)
        tmp.rename(f)
        print("  got", f.name, flush=True)
    with ThreadPoolExecutor(16) as pool:
        list(pool.map(one, hrefs))


def local(href: str):
    return FILES / "_".join(href.split("/")[-2:])


def read(href: str, res: int) -> tuple[np.ndarray, int, int]:
    """The part of a band inside the study area, put on the 10 m grid (20 m bands repeated). Returns rows and columns offset."""
    with rasterio.open(local(href)) as src:
        x0 = max(src.bounds.left, X0)
        y1 = min(src.bounds.top, Y1)
        x1 = min(src.bounds.right, X0 + W10 * 10)
        y0 = max(src.bounds.bottom, Y1 - H10 * 10)
        a = src.read(1, window=from_bounds(x0, y0, x1, y1, src.transform))
    if res == 20:
        a = a.repeat(2, 0).repeat(2, 1)
    return a, round((Y1 - y1) / 10), round((x0 - X0) / 10)


def main() -> None:
    plan = {}
    for y in YEARS:
        for tile in TILES:
            ss = sorted((slim(s) for s in query(tile, f"{y}-10-01", f"{y}-12-20", 10)), key=lambda s: s["cloud"])
            plan[(y, tile)] = [s for s in ss if s["nodata"] <= 10][:2]
    fetch([s["bands"][b]["href"] for ss in plan.values() for s in ss for b in ("red", "nir", "scl")])
    best = np.zeros((H10, W10), "float32")
    each = {}
    for y in YEARS:
        year = np.full((H10, W10), np.inf, "float32")
        for tile in TILES:
            for s in plan[(y, tile)]:
                red, r0, c0 = read(s["bands"]["red"]["href"], 10)
                nir, _, _ = read(s["bands"]["nir"]["href"], 10)
                scl, _, _ = read(s["bands"]["scl"]["href"], 20)
                scl = scl[: red.shape[0], : red.shape[1]]
                off = offset_from_sand(red, scl)
                with np.errstate(all="ignore"):
                    rr, nn = refl(red, off), refl(nir, off)
                    sv = 1.5 * (nn - rr) / (nn + rr + 0.5)
                sv[~np.isin(scl, (4, 5))] = np.inf          # only clear land counts
                sl = (slice(r0, r0 + sv.shape[0]), slice(c0, c0 + sv.shape[1]))
                year[sl] = np.fmin(year[sl], np.nan_to_num(sv, nan=np.inf))
                print(y, tile, s["date"], "cloud", s["cloud"], "offset", off, flush=True)
        year[~np.isfinite(year)] = 0
        best = np.maximum(best, year)
        each[f"savi_{y}"] = np.clip(year * 200, 0, 255).astype("uint8")   # each winter too: the newest ones give today's edge
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        np.savez_compressed(OUT, savi=np.clip(best * 200, 0, 255).astype("uint8"), **each)
    print("saved", OUT)


if __name__ == "__main__":
    main()
