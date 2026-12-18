"""Step 7. What the "draw my boundary" tool on the farm map needs.

    python scripts/farmwatch/latest.py            (after publish.py; needs the px cache for the second part)

maps/liwa/latest/{z}/{x}/{y}.webp   the newest Sentinel-2 pictures in true colour, 10 m, zoom 11 to 14, only around farmland
dash/years/{x}_{y}.png              for every 20 m square of farmland, how green it was each October to December since 2017, and how
                                    the latest pictures compare with the three years before. Cut like map tiles at zoom 13, so the
                                    page can add up the squares inside any line a farmer draws.
                                    Four pictures of 256 x 256 stacked, three numbers each (red, green, blue): slots 0 to 10 are the
                                    years from 2017, slot 11 is the change class (1 to 6, publish.STEPS). A year's value is
                                    round((NDVI + 0.05) * 250) + 1, and 0 means no reading.
"""
from __future__ import annotations

import json
import math
import shutil
from datetime import date

import httpx
import model as M
import numpy as np
import rasterio
from cube import CACHE, CRS, TILES, TRANSFORM, H, W, refl
from observe import tile_mask
from PIL import Image
from publish import OUT, ROOT, STEPS, change_classes
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT
from rasterio.warp import Resampling, reproject

LIVE = ROOT / "site" / "maps" / "liwa"
YEARS = OUT / "years"
SLOTS, ZY = 12, 13
# The farm in the website's demo of the drawing tool (partners page): its edge traced by hand on the aerial photo. The satellite's
# estimate of the same farm (field DEMO) takes in some houses and misses two corners, which is what the tool is for.
DEMO = "f2426"
DEMO_LINE = [(53.7307, 23.12854),
             (53.73389, 23.12855), (53.73376, 23.12714), (53.73356, 23.12538), (53.73185, 23.12522), (53.73116, 23.12665), (53.73077, 23.12719)]


def bounds(x0: int, y0: int, x1: int, y1: int, z: int) -> tuple[float, float, float, float]:
    """Web Mercator box of a block of tiles (x1, y1 not included)."""
    r, n = 20037508.342789244, 2 ** z
    return (x0 / n * 2 * r - r, r - y1 / n * 2 * r, x1 / n * 2 * r - r, r - y0 / n * 2 * r)


def wanted(z: int, margin: float) -> set[tuple[int, int]]:
    """Tiles that lie within `margin` degrees of a field on the map."""
    n, out = 2 ** z, set()
    fx = lambda lon: int((lon + 180) / 360 * n)  # noqa: E731
    fy = lambda lat: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)  # noqa: E731
    for f in json.loads((OUT / "fields.json").read_text("utf-8"))["features"]:
        lo, la = f["properties"]["lon"], f["properties"]["lat"]
        out |= {(x, y) for x in range(fx(lo - margin), fx(lo + margin) + 1) for y in range(fy(la + margin), fy(la - margin) + 1)}
    return out


def whole(href: str, name: str):
    """The file, downloaded once (about 250 MB): almost all of it is needed, and reading it piece by piece over the net is far slower."""
    f = CACHE / "bands" / f"{name}.tif"
    if not f.exists():
        f.parent.mkdir(exist_ok=True)
        part = f.with_suffix(".part")
        with httpx.stream("GET", href, timeout=120, follow_redirects=True) as r, open(part, "wb") as out:
            r.raise_for_status()
            for b in r.iter_bytes(1 << 20):
                out.write(b)
        part.replace(f)
    return f


def picture() -> list[str]:
    """The two newest clear scenes (one per orbit) in natural colour, from the raw red, green and blue bands. (The archive's
    ready-made colour file is of no use here: it cuts off everything brighter than 0.36, which is most of the sand.)"""
    scenes = json.loads((CACHE / "scenes.json").read_text())
    quality = {(q["date"], q["tile"]): q for q in json.loads((CACHE / "scene_quality.json").read_text())}
    new = sorted((max((s for s in scenes[t] if quality.get((s["date"], t), {}).get("keep")), key=lambda s: s["date"]) for t in TILES), key=lambda s: s["date"], reverse=True)
    z = 14
    need = wanted(z, 0.008)
    xs, ys = [x for x, _ in need], [y for _, y in need]
    x0, x1, y0, y1 = min(xs), max(xs) + 1, min(ys), max(ys) + 1
    big = np.zeros(((y1 - y0) * 256, (x1 - x0) * 256, 3), "uint8")
    b = bounds(x0, y0, x1, y1, z)
    for k, band in enumerate(("B04", "B03", "B02")):
        for s in new:                       # the newer scene first; the other one only fills what it does not cover
            off = quality[(s["date"], s["tile"])]["offset"]
            with rasterio.open(whole(s["bands"]["red"]["href"].replace("B04", band), f"{s['date']}_{s['tile']}_{band}")) as src, WarpedVRT(
                    src, crs="EPSG:3857", transform=from_bounds(*b, big.shape[1], big.shape[0]), width=big.shape[1], height=big.shape[0], resampling=Resampling.cubic) as v:
                for row in range(0, big.shape[0], 1024):
                    a = v.read(1, window=((row, min(row + 1024, big.shape[0])), (0, big.shape[1]))).astype("float32")
                    part = big[row:row + 1024, :, k]
                    use = (part == 0) & (a > 0)
                    # reflectance 0.03 to 0.60 (red), and the same look for green and blue; a soft curve keeps shade and bright sand both readable
                    r = np.clip((a * 1e-4 + off - 0.03) / ((0.60, 0.50, 0.38)[k] - 0.03), 0, 1) ** 0.75
                    part[use] = (r[use] * 254 + 1).astype("uint8")
            print("picture", band, s["date"], s["tile"], flush=True)
    big[big.min(2) == 0] = 0
    im, total = Image.fromarray(big), 0
    for zz in (14, 13, 12, 11):
        k = 2 ** (14 - zz)
        for x, y in {(x // k, y // k) for x, y in need}:
            left, top = (x * k - x0) * 256, (y * k - y0) * 256
            t = im.crop((left, top, left + 256 * k, top + 256 * k))
            if k > 1:
                t = t.resize((256, 256), Image.LANCZOS)
            p = LIVE / "latest" / str(zz) / str(x) / f"{y}.webp"
            p.parent.mkdir(parents=True, exist_ok=True)
            t.save(p, quality=80, method=6)
            total += p.stat().st_size
    print("latest:", total // 1024, "KB")
    return [s["date"] for s in new]


def years() -> None:
    """NDVI of every farm pixel per autumn: the middle of that season's good pictures, after taking out what a whole picture
    shares (the same step as for the fields, model.region_effect), each place from its own orbit only."""
    m, lab = np.load(CACHE / "mask.npz"), np.load(CACHE / "labels.npy")
    take = np.flatnonzero(m["farm"] | m["sand"])
    with np.load(CACHE / "obs.npz") as o:
        dates, home, nd = [str(d) for d in o["dates"]], o["home"], o["ndvi"]
    eff = M.region_effect(nd, np.array([int(d[5:7]) for d in dates]), home)
    quality = {(q["date"], q["tile"]): q for q in json.loads((CACHE / "scene_quality.json").read_text())}
    scenes = json.loads((CACHE / "scenes.json").read_text())
    farm = lab.flat[take] > 0
    orbit = np.where(farm, home[np.maximum(lab.flat[take], 1) - 1], -1)
    out = np.zeros((SLOTS, H, W), "uint8")
    for k, y in enumerate(range(2017, date.today().year + 1)):
        v = np.full(len(take), np.nan, "float32")
        for ti, t in enumerate(TILES):
            here, rows = tile_mask(t, lab.shape, scenes[t][0]).flat[take] & (orbit == ti), []
            row = np.flatnonzero(home == ti)[0]
            for s in scenes[t]:
                q = quality.get((s["date"], t), {})
                if s["date"][:4] != str(y) or s["date"][5:7] not in ("10", "11", "12") or not q.get("keep"):
                    continue
                z = np.load(CACHE / "px" / f"{s['date']}_{t}.npz")
                red, nir = refl(z["red"], q["offset"]), refl(z["nir"], q["offset"])
                rows.append(np.where(here & np.isin(z["scl"], (4, 5)), (nir - red) / (nir + red) - eff[row, dates.index(s["date"])], np.nan))
            if rows:
                v[here] = M.nanmed(np.stack(rows), 0)[here]
        ok = np.isfinite(v)
        out[k].flat[take[ok]] = np.clip(np.round((v[ok] + 0.05) * 250) + 1, 1, 255).astype("uint8")
        print(y, "squares with a reading:", int(ok.sum()), flush=True)
    out[SLOTS - 1] = change_classes()
    shutil.rmtree(YEARS, ignore_errors=True)
    YEARS.mkdir(parents=True)
    total, names = 0, []
    for x, y in sorted(wanted(ZY, 0.003)):
        a = np.zeros((SLOTS, 256, 256), "uint8")
        reproject(out, a, src_transform=TRANSFORM, src_crs=CRS, dst_transform=from_bounds(*bounds(x, y, x + 1, y + 1, ZY), 256, 256), dst_crs=3857, resampling=Resampling.nearest)
        if not a.any():
            continue
        p = YEARS / f"{x}_{y}.png"
        Image.fromarray(a.reshape(4, 3, 256, 256).transpose(0, 2, 3, 1).reshape(1024, 256, 3), "RGB").save(p, optimize=True)
        total += p.stat().st_size
        names.append(p.stem)
    print("years:", len(names), "tiles,", total // 1024, "KB")


def demo() -> None:
    """dash/demo.json: the estimate, the hand-drawn line, and the real numbers inside it, read back from the published tiles."""
    from shapely.geometry import Point, Polygon
    n, res = 2 ** ZY * 256, json.loads((OUT / "fields.json").read_text("utf-8"))["features"]
    f = next(q for q in res if q["properties"]["id"] == DEMO)
    merc = lambda p: ((p[0] + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(p[1]))) / math.pi) / 2 * n)  # noqa: E731
    poly = Polygon([merc(p) for p in DEMO_LINE])
    x0, y0, x1, y1 = (int(v) for v in poly.bounds)
    got = [[] for _ in range(SLOTS)]
    for x in range(x0, x1 + 2):
        for y in range(y0, y1 + 2):
            if poly.contains(Point(x + 0.5, y + 0.5)):
                a = np.asarray(Image.open(YEARS / f"{x >> 8}_{y >> 8}.png"))
                for s in range(SLOTS):
                    got[s].append(int(a[(s // 3) * 256 + (y & 255), x & 255, s % 3]))
    ny = len(f["properties"]["yr"])
    v = [np.mean([(q - 1) / 250 - 0.05 for q in got[s] if q]) - M.SAND_NDVI for s in range(ny)]
    k = math.cos(math.radians(DEMO_LINE[0][1])) * 40075016.686 / n
    c = [q for q in got[SLOTS - 1] if q]
    g = f["geometry"]
    est = g["coordinates"][0] if g["type"] == "Polygon" else max((p[0] for p in g["coordinates"]), key=len)
    (OUT / "demo.json").write_text(json.dumps({"id": DEMO, "line": DEMO_LINE, "estimate": est, "estimate_ha": f["properties"]["ha"], "ha": round(poly.area * k * k / 1e4, 1), "years": list(range(2017, 2017 + ny)),
                                               "yr": [round(float(max(0, q) / max(v)), 2) for q in v], "weak": round(100 * sum(q <= 2 for q in c) / len(c)), "green": round(100 * sum(q >= 5 for q in c) / len(c))}, separators=(",", ":")))


def main() -> None:
    assert len(STEPS) == 6
    f = OUT / "meta.json"
    meta = json.loads(f.read_text("utf-8"))
    meta["latest"] = {"dates": picture(), "zoom": [11, 14]}
    f.write_text(json.dumps(meta, indent=1))
    years()
    demo()


if __name__ == "__main__":
    main()
