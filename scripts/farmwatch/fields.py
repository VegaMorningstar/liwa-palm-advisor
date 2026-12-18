"""Step 2b. Draw the fields: one outline for every farm plot that was green in any year since 2017, living or dead.

The 132 official palm blocks (MOCCAE, 2018) keep their own outlines. The rest is traced from the satellite:
  land     ground that was clearly green in some winter, plus palm land found by embed.py that was at least faintly green in
           three winters (young and thin palms look almost like sand in a 20 m picture).
  plots    that land is cut where the ground itself changes: along tracks, tree lines and walls (plot_edges.npy). Cuts between
           pieces that look alike are undone, and nothing smaller than 0.9 ha is left on its own.
Because a place only has to have been green once, a farm that died in 2019 is on the map; tracing today's green would miss
exactly the farms that matter most. A plot is what the satellite can tell apart. It is not a legal boundary.

    python scripts/farmwatch/fields.py   ->  .cache/farmwatch/{labels.npy, mask.npz, fields.geojson, trace_quality.json}
"""
from __future__ import annotations

import heapq
import json

import numpy as np
from cube import CACHE, CRS, FIRST_YEAR, RES, ROOT, TRANSFORM, X0, Y1, H, W, first_survey
from pyproj import Transformer
from rasterio import features
from rasterio.transform import from_origin
from scipy import ndimage as nd
from shapely.geometry import mapping, shape
from shapely.ops import transform as reproject
from shapely.ops import unary_union

MIN_HA = 0.9
WEAK_EDGE = 1.0         # plot_edges below this (about the middle of all values on farm land) is not a boundary
FAINT = 0.105           # SAVI: two noise widths above the dunes (see cube.GREEN)
THREE = np.ones((3, 3))
T10 = from_origin(X0, Y1, 10, 10)
fwd = Transformer.from_crs(4326, CRS, always_xy=True).transform
inv = Transformer.from_crs(CRS, 4326, always_xy=True).transform


def official() -> list[dict]:
    fs = json.loads((ROOT / "site" / "dash" / "moccae.json").read_text("utf-8"))["features"]
    return [{"id": f["properties"]["id"], "ha": f["properties"]["ha"], "geom": reproject(fwd, shape(f["geometry"]))} for f in fs]

def twice(a: np.ndarray) -> np.ndarray:
    return a.repeat(2, 0).repeat(2, 1)


def merge(lab: np.ndarray, edge: np.ndarray, small: int, weak: float, largest: int = 900) -> np.ndarray:
    """Join neighbouring pieces across their weakest shared edge, smallest piece first: always below `small` pixels, and up to
    `largest` pixels while the edge between them is weaker than `weak`."""
    n = int(lab.max()) + 1
    size = np.bincount(lab.ravel(), minlength=n).astype(float)
    parent = np.arange(n)
    near: list[dict] = [{} for _ in range(n)]
    for a, b, ea, eb in ((lab[:, :-1], lab[:, 1:], edge[:, :-1], edge[:, 1:]), (lab[:-1], lab[1:], edge[:-1], edge[1:])):
        k = (a != b) & (a > 0) & (b > 0)
        lo, hi = np.minimum(a[k], b[k]).astype("int64"), np.maximum(a[k], b[k]).astype("int64")
        keys, idx = np.unique(lo * n + hi, return_inverse=True)
        total, count = np.bincount(idx, weights=np.maximum(ea[k], eb[k])), np.bincount(idx)
        for key, t, c in zip(keys.tolist(), total.tolist(), count.tolist()):
            i, j = divmod(key, n)
            old = near[i].get(j, (0.0, 0))
            near[i][j] = near[j][i] = (old[0] + t, old[1] + c)
    heap = [(size[i], i) for i in range(1, n) if size[i] > 0]
    heapq.heapify(heap)
    while heap:
        z, i = heapq.heappop(heap)
        if parent[i] != i or z != size[i] or not near[i]:
            continue
        j, (t, c) = min(near[i].items(), key=lambda q: q[1][0] / q[1][1])
        if not (z < small or (t / c < weak and z + size[j] < largest)):
            continue
        parent[i] = j
        size[j] += z
        for k, (t2, c2) in near[i].items():
            near[k].pop(i, None)
            if k != j:
                old = near[j].get(k, (0.0, 0))
                near[j][k] = near[k][j] = (old[0] + t2, old[1] + c2)
        near[i] = {}
        heapq.heappush(heap, (size[j], j))

    def root(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    return np.array([root(i) for i in range(n)], "int32")[lab]


def plots(taken: np.ndarray) -> np.ndarray:
    """Numbered farm plots on the 10 m grid, outside the official blocks."""
    from skimage.segmentation import watershed
    prob, edge = np.load(CACHE / "palm_prob.npy"), np.load(CACHE / "plot_edges.npy")
    win = np.sort(np.nan_to_num(np.stack([np.load(f)["savi"] for f in sorted(CACHE.glob("winter_*.npz"))]), nan=-1), axis=0)
    third = twice(win[-3]).astype("float32")             # the third greenest winter: one wet year or one bad picture cannot decide
    del win
    green = twice(first_survey("planted"))        # clearly green ground of the first survey, without gravel and towns
    faint = third >= FAINT
    thin = nd.binary_opening(nd.binary_closing((prob >= 50) & nd.binary_dilation(faint, iterations=3), THREE), np.ones((4, 4)))
    land = nd.binary_opening(nd.binary_closing(green | thin, THREE), THREE) | green
    land &= green | faint | nd.binary_erosion(nd.binary_closing(land & faint, np.ones((7, 7))))
    land &= ~twice(taken)
    g = nd.gaussian_filter(edge, 1.0).astype("float32")
    del edge
    seeds, _ = nd.label((g == nd.minimum_filter(g, size=5)) & land, THREE)
    lab = merge(watershed(g, seeds, mask=land).astype("int32"), g, round(MIN_HA * 100), WEAK_EDGE)
    _, lab = np.unique(lab, return_inverse=True)
    lab = lab.reshape(land.shape).astype("int32")
    n = int(lab.max())
    ix = np.arange(1, n + 1)
    ha = np.bincount(lab.ravel(), minlength=n + 1)[1:] / 100
    inner = lab > 0                                       # pixels whose four neighbours belong to the same plot
    inner[1:] &= lab[1:] == lab[:-1]
    inner[:-1] &= lab[1:] == lab[:-1]
    inner[:, 1:] &= lab[:, 1:] == lab[:, :-1]
    inner[:, :-1] &= lab[:, 1:] == lab[:, :-1]
    half_width = nd.maximum(nd.distance_transform_edt(inner), lab, ix)
    known = nd.mean(green, lab, ix) >= 0.5
    # a plot with no clearly green ground must be palm-like, green enough and compact: roadside trees and yards are not
    sure = (nd.mean(prob, lab, ix) >= 65) & (nd.mean(faint, lab, ix) >= 0.5) & (nd.median(third, lab, ix) >= 0.12) & (half_width >= 3.5) & (ha * 100 / (4 * np.maximum(half_width, 1) ** 2) < 4)
    ok = (ha >= 0.8) & (known | sure)
    print("plots", int(ok.sum()), "of", n, "| on ground the first survey missed:", int((ok & ~known).sum()))
    new = np.zeros(n + 1, "int32")
    new[ix[ok]] = np.arange(1, ok.sum() + 1)
    return new[lab]


def halve(a: np.ndarray) -> np.ndarray:
    """10 m numbers to the 20 m grid of the pictures: the number two of the four pixels share, else the first that is not empty."""
    p, q, r, s = a[::2, ::2], a[::2, 1::2], a[1::2, ::2], a[1::2, 1::2]
    out = np.select([(p == q) & (p > 0), (r == s) & (r > 0), (p == r) & (p > 0), (q == s) & (q > 0), (p == s) & (p > 0), (q == r) & (q > 0)], [p, r, p, q, p, q], 0)
    return np.where((out == 0) & ((a[::2, ::2] > 0).astype(int) + (q > 0) + (r > 0) + (s > 0) >= 2), np.maximum.reduce([p, q, r, s]), out)


OSM = '[out:json][timeout:120];(way["landuse"~"^(residential|industrial|commercial|retail|construction|military)$"](22.8,53.25,23.45,54.4);relation["landuse"~"^(residential|industrial|commercial|retail|construction|military)$"](22.8,53.25,23.45,54.4);way["amenity"~"^(hospital|school|university|prison)$"](22.8,53.25,23.45,54.4););out geom;'


def town() -> np.ndarray:
    """Industrial, commercial and military ground from OpenStreetMap: green there is landscaping, not farming. "Residential"
    is left alone on purpose: in Liwa it covers whole farming villages, and using it removed real palm farms."""
    f = CACHE / "osm_town.json"
    if not f.exists():
        import httpx
        r = httpx.post("https://overpass-api.de/api/interpreter", data={"data": OSM}, timeout=180, headers={"User-Agent": "python-httpx"})
        r.raise_for_status()
        f.write_text(r.text, "utf-8")
    from shapely.geometry import Polygon
    ps = []
    for e in json.loads(f.read_text("utf-8"))["elements"]:
        if e.get("tags", {}).get("landuse") == "residential":
            continue
        rings = [e["geometry"]] if "geometry" in e else [m["geometry"] for m in e.get("members", []) if m.get("role") == "outer" and "geometry" in m]
        ps += [Polygon([(q["lon"], q["lat"]) for q in g]).buffer(0) for g in rings if len(g) >= 4]
    return features.rasterize([(reproject(fwd, g), 1) for g in ps if not g.is_empty], out_shape=(H, W), transform=TRANSFORM).astype(bool) if ps else np.zeros((H, W), bool)

def main() -> None:
    blocks = official()
    lab = np.zeros((H, W), "int32")
    rows = []
    for b in blocks:            # official outlines: pixels whose centre is inside
        m = features.rasterize([(b["geom"], 1)], out_shape=(H, W), transform=TRANSFORM).astype(bool) & (lab == 0)
        if m.sum() * RES * RES / 1e4 < 0.4:
            m = features.rasterize([(b["geom"], 1)], out_shape=(H, W), transform=TRANSFORM, all_touched=True).astype(bool) & (lab == 0)
        rows.append({"id": b["id"], "src": "official", "geom": b["geom"], "px": int(m.sum()), "ha": b["ha"]})
        lab[m] = len(rows)
    fine = plots(nd.binary_dilation(lab > 0, THREE))
    coarse = halve(fine)
    coarse[lab > 0] = 0
    px = np.bincount(coarse.ravel(), minlength=int(fine.max()) + 1)
    ha = np.bincount(fine.ravel()) / 100
    found = nd.find_objects(fine)
    order = sorted((i for i in range(1, len(found) + 1) if found[i - 1] and px[i] >= 15), key=lambda i: found[i - 1][1].start)        # numbered from west to east
    new = np.zeros(len(ha), "int32")
    for j, i in enumerate(order, 1):
        sl = found[i - 1]
        m = fine[sl] == i
        tr = from_origin(X0 + sl[1].start * 10, Y1 - sl[0].start * 10, 10, 10)
        g = unary_union([shape(q) for q, _ in features.shapes(m.astype("uint8"), mask=m, transform=tr)]).simplify(9, preserve_topology=True).buffer(0)
        rows.append({"id": f"f{j:04d}", "src": "traced", "geom": g, "px": int(px[i]), "ha": round(float(ha[i]), 1)})
        new[i] = len(rows)
    lab = np.where(coarse > 0, new[coarse], lab)
    np.save(CACHE / "labels.npy", lab)
    m = np.load(CACHE / "mask.npz")
    np.savez_compressed(CACHE / "mask.npz", farm=lab > 0, sand=m["sand"] & ~nd.binary_dilation(lab > 0, THREE, iterations=10), ever=m["ever"])
    built = town()
    share = np.bincount(lab[lab > 0], weights=built[lab > 0], minlength=len(rows) + 1)[1:] / np.maximum(1, np.bincount(lab[lab > 0], minlength=len(rows) + 1)[1:])
    fs = []
    for r, b in zip(rows, share):
        fs.append({"type": "Feature", "geometry": mapping(reproject(inv, r["geom"])), "properties": {"id": r["id"], "src": r["src"], "px": r["px"], "ha": r["ha"], "town": round(float(b), 2)}})
    (CACHE / "fields.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": fs}))
    area = {s: round(sum(r["ha"] for r in rows if r["src"] == s)) for s in ("official", "traced")}
    q = {"fields": len(rows), "by_source": {s: sum(r["src"] == s for r in rows) for s in area}, "ha": area, "median_plot_ha": float(np.median([r["ha"] for r in rows if r["src"] == "traced"])),
         "town": {"fields_mostly_in_town": int((share > 0.5).sum())}, "palm_land_test": json.loads((CACHE / "palm_test.json").read_text()), "grid": f"EPSG:{CRS}, outlines 10 m, series {RES} m", "since": FIRST_YEAR}
    (CACHE / "trace_quality.json").write_text(json.dumps(q, indent=1))
    print(json.dumps(q, indent=1))


if __name__ == "__main__":
    main()
