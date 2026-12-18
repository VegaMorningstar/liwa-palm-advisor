"""Step 2a. Where is palm land, and where does one farm plot end and the next begin? At 10 m, from learned features.

AlphaEarth Foundations gives every 10 m pixel 64 numbers a year that sum up a whole year of optical, radar and other pictures.
Two things are made from them:
  palm land    a classifier that learned from the 132 official palm blocks (2018 features, 2018 map), from bare sand and from
               ground known not to be farmed. Tested on areas it had not seen it finds 92 % of the official palm land and calls
               0.2 % of bare sand a farm; tracing green ground alone found 68 %. Roads, oil fields and salt flats fool it, so
               fields.py also asks for real green in at least three winters.
  plot edges   how sharply the 64 numbers change from pixel to pixel: tracks, tree lines and walls stand out.

    pip install duckdb scikit-learn scikit-image
    python scripts/farmwatch/embed.py     ->  .cache/farmwatch/{palm_prob.npy, plot_edges.npy}     (about 14 GB of downloads, kept in aef/)

Data: "The AlphaEarth Foundations Satellite Embedding dataset is produced by Google and Google DeepMind." CC BY 4.0, read from
the Taylor Geospatial copy on Source Cooperative.
"""
from __future__ import annotations

import json
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")

import numpy as np  # noqa: E402
import rasterio  # noqa: E402
from cube import BBOX, CACHE, X0, Y1, H, W, first_survey  # noqa: E402
from pyproj import Transformer  # noqa: E402
from rasterio import features  # noqa: E402
from rasterio.transform import from_origin  # noqa: E402
from rasterio.warp import Resampling, reproject, transform_bounds  # noqa: E402
from rasterio.windows import Window  # noqa: E402
from scipy import ndimage as nd  # noqa: E402

AEF = CACHE / "aef"
INDEX = "https://data.source.coop/tge-labs/aef/v1/annual/aef_index.parquet"
YEARS = (2018, 2025)        # the year of the official map, and the newest
H10, W10 = H * 2, W * 2
T10 = from_origin(X0, Y1, 10, 10)
SIDE = 10240                # one stored block: 1024 x 1024 pixels of 10 m
THREE = np.ones((3, 3))


def unpack(v: np.ndarray) -> np.ndarray:
    v = v.astype("float32")
    return (v / 127.5) ** 2 * np.sign(v)


def download() -> None:
    import duckdb
    AEF.mkdir(parents=True, exist_ok=True)
    idx = AEF / "index.parquet"
    if not idx.exists():
        import httpx
        with httpx.stream("GET", INDEX, timeout=300, follow_redirects=True) as r, open(idx, "wb") as f:
            for c in r.iter_bytes():
                f.write(c)
    held = threading.local()

    def band(a):
        url, b, r, c = a
        for k in range(6):
            try:
                if getattr(held, "url", None) != url:
                    held.src, held.url = rasterio.open("/vsicurl/" + url), url
                return held.src.read(b, window=Window(c * 1024, r * 1024, 1024, 1024))
            except rasterio.errors.RasterioIOError:
                held.url = None
                time.sleep(2 * (k + 1))
        raise RuntimeError(url)
    with ThreadPoolExecutor(24) as pool:
        for zone in (32639, 32640):         # east of 54 E the pictures are stored in the next zone
            f = Transformer.from_crs(4326, zone, always_xy=True).transform
            lon0 = BBOX[0] if zone == 32639 else 53.98
            xs, ys = f([lon0, lon0, BBOX[2], BBOX[2]], [BBOX[1], BBOX[3], BBOX[1], BBOX[3]])
            for y in YEARS:
                q = f"select utm_west, utm_south, path from '{idx.as_posix()}' where year={y} and crs='EPSG:{zone}' and utm_west<{max(xs)} and utm_east>{min(xs)} and utm_south<{max(ys)} and utm_north>{min(ys)}"
                for w, s, p in duckdb.sql(q).fetchall():
                    url = "https://data.source.coop/" + p.split("source.coop/")[1]
                    for r in range(8):
                        for c in range(8):
                            x, yy = int(w) + c * SIDE, int(s) + r * SIDE      # the files start at the south edge
                            out = AEF / f"{zone}_{y}_{x}_{yy}.npy"
                            if x > max(xs) or x + SIDE < min(xs) or yy > max(ys) or yy + SIDE < min(ys) or out.exists():
                                continue
                            a = np.stack(list(pool.map(band, [(url, b, r, c) for b in range(1, 65)])))
                            np.save(str(out) + ".part.npy", a)
                            os.replace(str(out) + ".part.npy", out)


def blocks(year: int):
    """(zone, south-west corner, 64 x 1024 x 1024 int8 with north up) for every stored block."""
    for f in sorted(AEF.glob(f"326??_{year}_*.npy")):
        z, _, x, y = f.stem.split("_")
        yield int(z), int(x), int(y), np.load(f)[:, ::-1]


def place(a: np.ndarray, z: int, x: int, y: int, onto: np.ndarray) -> None:
    """Lay one block on the study grid (nearest pixel), keeping the larger value where blocks overlap."""
    b = transform_bounds(z, 32639, x, y, x + SIDE, y + SIDE) if z != 32639 else (x, y, x + SIDE, y + SIDE)
    c0, c1 = max(int((b[0] - X0) // 10) - 1, 0), min(int((b[2] - X0) // 10) + 2, W10)
    r0, r1 = max(int((Y1 - b[3]) // 10) - 1, 0), min(int((Y1 - b[1]) // 10) + 2, H10)
    if c0 >= c1 or r0 >= r1:
        return
    g = np.zeros((r1 - r0, c1 - c0), a.dtype)
    reproject(a, g, src_transform=from_origin(x, y + SIDE, 10, 10), src_crs=f"EPSG:{z}", dst_transform=from_origin(X0 + c0 * 10, Y1 - r0 * 10, 10, 10),
              dst_crs="EPSG:32639", resampling=Resampling.nearest)
    onto[r0:r1, c0:c1] = np.maximum(onto[r0:r1, c0:c1], g)


def samples() -> tuple[np.ndarray, ...]:
    """Features, label (1 official palms, 0 known not farmed, -1 bare sand) and 8 km area of training pixels, 2018."""
    from fields import official
    ever = first_survey("ever").repeat(2, 0).repeat(2, 1)
    off = [b["geom"] for b in official()]
    on = features.rasterize([(g, 1) for g in off], out_shape=(H10, W10), transform=T10).astype(bool)
    core = features.rasterize([(g.buffer(-12), 1) for g in off if not g.buffer(-12).is_empty], out_shape=(H10, W10), transform=T10).astype(bool)
    hard = first_survey("not_farmed").repeat(2, 0).repeat(2, 1) & ~on       # gravel and towns found by the first survey
    sand = ~nd.binary_dilation(ever | on, THREE, iterations=15)
    rng = np.random.default_rng(1)
    X, y, area = [], [], []
    for z, x0, y0, a in blocks(2018):
        if z != 32639:
            continue
        r0, c0 = (Y1 - (y0 + SIDE)) // 10, (x0 - X0) // 10
        rs, cs = slice(max(r0, 0), min(r0 + 1024, H10)), slice(max(c0, 0), min(c0 + 1024, W10))
        if rs.start >= rs.stop or cs.start >= cs.stop:
            continue
        for lb, m, n in ((1, core, None), (0, hard, 6000), (-1, sand, 1500)):
            i = np.flatnonzero(m[rs, cs])
            i = i if n is None or len(i) <= n else rng.choice(i, n, replace=False)
            r, c = np.unravel_index(i, (rs.stop - rs.start, cs.stop - cs.start))
            v = a[:, r + rs.start - r0, c + cs.start - c0].T
            ok = v[:, 0] != -128
            X.append(unpack(v[ok]))
            y.append(np.full(ok.sum(), lb))
            area.append((((x0 + (c + cs.start - c0) * 10) // 8000) * 1000 + y0 // 8000)[ok])
    return np.concatenate(X), np.concatenate(y), np.concatenate(area)


def classify() -> np.ndarray:
    from sklearn.ensemble import HistGradientBoostingClassifier
    from sklearn.linear_model import LogisticRegression
    X, y, area = samples()

    def trees():
        return HistGradientBoostingClassifier(max_iter=200, learning_rate=0.08, max_leaf_nodes=31, l2_regularization=1, class_weight="balanced")
    p = np.zeros(len(y))
    for k in range(5):                       # whole areas are held back, so neighbouring pixels cannot give the answer away
        far = area % 5 != k
        p[~far] = trees().fit(X[far], y[far] == 1).predict_proba(X[~far])[:, 1]
    test = {"official_palm_land_found": round(float((p[y == 1] >= 0.5).mean()), 3), "not_farmed_called_farm": round(float((p[y == 0] >= 0.5).mean()), 3),
            "sand_called_farm": round(float((p[y == -1] >= 0.5).mean()), 4)}
    print(test, flush=True)
    (CACHE / "palm_test.json").write_text(json.dumps(test))
    best, quick = trees().fit(X, y == 1), LogisticRegression(max_iter=400, class_weight="balanced").fit(X, y == 1)
    w, b = quick.coef_[0].astype("float32"), float(quick.intercept_[0])
    out = np.zeros((H10, W10), "uint8")
    for year in YEARS:
        for z, x, yy, a in blocks(year):
            ok = a[0] != -128
            pr = np.zeros(ok.shape, "uint8")
            if ok.any():
                v = unpack(a[:, ok].T)
                worth = v @ w + b > -2.5     # the quick model rules out plain sand, the better one decides the rest
                q = np.zeros(len(v), "float32")
                if worth.any():
                    q[worth] = best.predict_proba(v[worth])[:, 1]
                pr[ok] = np.clip(q * 100, 1, 100)
            place(pr, z, x, yy, out)
    return out


def edges() -> np.ndarray:
    out = np.zeros((H10, W10), "float32")
    for z, x, y, a in blocks(YEARS[-1]):
        ok = a[0] != -128
        if not ok.any():
            continue
        g = np.zeros(ok.shape, "float32")
        for k in range(64):
            v = nd.gaussian_filter(unpack(a[k]), 0.7)
            g += nd.sobel(v, 0) ** 2 + nd.sobel(v, 1) ** 2
        place(np.sqrt(g) * ok, z, x, y, out)
    return out


if __name__ == "__main__":
    download()
    np.save(CACHE / "palm_prob.npy", classify())
    np.save(CACHE / "plot_edges.npy", edges())
