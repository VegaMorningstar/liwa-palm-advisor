"""Step 5. Write what the website and the bot read: site/dash/.

    python scripts/farmwatch/publish.py

fields.json       every field: outline, status and the numbers behind it (GeoJSON)
series/<n>.json   the ten-year record of 100 fields each, fetched when a field is opened, with what the farm report needs: where
                  inside the field the change is, how it compares with its neighbours, and its warmth year by year
places.json       village names (OpenStreetMap), kept by hand
analytics.json    the region's charts, the backtest and the quality-control record
inside_<r><c>.png the change inside each field at 20 m, four pictures
blocks.json       the 132 official palm blocks only (the 3D story on the proof page draws them)
liwa-fields.csv   the same table for a spreadsheet or GIS
"""
from __future__ import annotations

import csv
import json

import numpy as np
import rasterio
from cube import CACHE, CRS, ROOT, TILES, TRANSFORM, H, W, refl
from model import SAND_NDVI, baseline, nanmed
from observe import tile_mask
from PIL import Image
from rasterio.warp import Resampling, calculate_default_transform, reproject

OUT = ROOT / "site" / "dash"
STEPS = [(-9, -0.45, "#8e1b1b"), (-0.45, -0.25, "#e34948"), (-0.25, -0.12, "#f2a08f"), (-0.12, 0.12, "#8f9a96"), (0.12, 0.25, "#9cc5e8"), (0.25, 9, "#2a78d6")]


ONLY_CSV = {"z", "ndvi", "usual", "ndmi", "swing", "nbase", "pass"}      # the map never shows these; they stay in the spreadsheet


def r5(c):
    return [r5(x) for x in c] if isinstance(c[0], (list, tuple)) else [round(c[0], 5), round(c[1], 5)]


def change_classes() -> np.ndarray:
    """Per pixel: the last three good pictures against the same weeks of the three years before, as a share of the plant signal."""
    scenes = json.loads((CACHE / "scenes.json").read_text())
    quality = {(q["date"], q["tile"]): q for q in json.loads((CACHE / "scene_quality.json").read_text())}
    m = np.load(CACHE / "mask.npz")
    lab = np.load(CACHE / "labels.npy")
    take = np.flatnonzero(m["farm"] | m["sand"])
    ever = m["ever"].flat[take] & (lab.flat[take] > 0)
    res = np.full(len(take), np.nan, "float32")
    for t in TILES:
        good = [s["date"] for s in scenes[t] if quality.get((s["date"], t), {}).get("keep")]
        new = good[-3:]
        doy = lambda d: (np.datetime64(d) - np.datetime64(d[:4] + "-01-01")).astype(int)  # noqa: E731
        mid, yr = np.median([doy(d) for d in new]), int(new[-1][:4])
        old = [d for d in good if yr - 3 <= int(d[:4]) < yr and abs(doy(d) - mid) <= 25]

        def med(ds):
            v = []
            for d in ds:
                z = np.load(CACHE / "px" / f"{d}_{t}.npz")
                off = quality[(d, t)]["offset"]
                red, nir = refl(z["red"], off), refl(z["nir"], off)
                v.append(np.where(np.isin(z["scl"], (4, 5)), (nir - red) / (nir + red), np.nan))
            return nanmed(np.stack(v), 0)
        a, b = med(new), med(old)
        here = tile_mask(t, lab.shape, scenes[t][0]).flat[take] & np.isnan(res)
        rel = (a - b) / np.maximum(b - SAND_NDVI, 0.05)
        res[here] = rel[here]
        print("inside:", t, new, "against", len(old), "earlier pictures")
    code = np.zeros((H, W), "uint8")
    for k, (lo, hi, _) in enumerate(STEPS, 1):
        code.flat[take[ever & (res >= lo) & (res < hi)]] = k
    return code


def inside() -> tuple[dict, dict]:
    """The change inside the fields as pictures for the map, and as shares per field (within)."""
    code = change_classes()
    where = within(code, np.load(CACHE / "labels.npy"))
    tr, w, h = calculate_default_transform(CRS, 3857, W, H, *rasterio.transform.array_bounds(H, W, TRANSFORM))
    dst = np.zeros((h, w), "uint8")
    reproject(code, dst, src_transform=TRANSFORM, src_crs=CRS, dst_transform=tr, dst_crs=3857, resampling=Resampling.nearest)
    pal = [0, 0, 0] + [int(c[i:i + 2], 16) for _, _, c in STEPS for i in (1, 3, 5)]
    parts = []
    from pyproj import Transformer
    inv = Transformer.from_crs(3857, 4326, always_xy=True).transform
    hh, ww = -(-h // 2), -(-w // 2)
    for r in range(2):
        for c in range(2):
            p = dst[r * hh:(r + 1) * hh, c * ww:(c + 1) * ww]
            im = Image.fromarray(p, "P")
            im.putpalette(pal + [0] * (768 - len(pal)))
            im.save(OUT / f"inside_{r}{c}.png", optimize=True, transparency=0)
            x0, y1 = tr * (c * ww, r * hh)
            x1, y0 = tr * (c * ww + p.shape[1], r * hh + p.shape[0])
            (lo0, la1), (lo1, la0) = inv(x0, y1), inv(x1, y0)
            parts.append({"file": f"inside_{r}{c}.png", "corners": [[round(v, 6) for v in q] for q in ((lo0, la1), (lo1, la1), (lo1, la0), (lo0, la0))]})
    return {"parts": parts, "steps": [{"from": a, "to": b, "c": c} for a, b, c in STEPS]}, where


def within(code: np.ndarray, lab: np.ndarray) -> dict[int, list]:
    """For every field: the share of its 20 m squares in three groups (clearly weaker, about the same, clearly greener), and on
    which side the weaker ones lie. A side is only named when a real part, not a few squares or nearly everything, is weak."""
    from scipy import ndimage as nd
    out = {}
    for n, box in enumerate(nd.find_objects(lab), 1):
        if box is None:
            continue
        mine, c = lab[box] == n, code[box]
        seen = mine & (c > 0)
        k = int(seen.sum())
        if k < 12:
            continue
        weak, green = seen & (c <= 2), seen & (c >= 5)
        share, side = weak.sum() / k, None
        if 0.10 <= share <= 0.70 and weak.sum() >= 5:
            (y, x), (wy, wx) = np.argwhere(seen).mean(0), np.argwhere(weak).mean(0)
            dy, dx, size = y - wy, wx - x, np.sqrt(k / np.pi)           # up is north; size: the radius of a round field this big
            if np.hypot(dx, dy) >= 0.30 * size:
                side = ("e", "ne", "n", "nw", "w", "sw", "s", "se")[int(round(np.degrees(np.arctan2(dy, dx)) / 45)) % 8]
        out[n - 1] = [round(float(share) * 100), round(float(green.sum() / k) * 100), side]
    return out


def beside(fs: list[dict]) -> dict[int, list]:
    """How green each field is now against the judged fields within 2.5 km and in all of Liwa: the share it is greener than."""
    from scipy.spatial import cKDTree
    ok = [i for i, f in enumerate(fs) if f["status"] in ("normal", "watch", "flag") and f["ndvi"] is not None]
    v = np.array([fs[i]["ndvi"] for i in ok])
    xy = np.array([[fs[i]["lon"] * 102300, fs[i]["lat"] * 110700] for i in ok])
    out = {}
    for a, near in enumerate(cKDTree(xy).query_ball_point(xy, 2500)):
        near = [b for b in near if b != a]
        out[ok[a]] = [round(100 * float(np.mean(v[near] < v[a]))) if len(near) >= 10 else None, len(near), round(100 * float(np.mean(v < v[a])))]
    return out


def warmth(n: int) -> dict[int, list]:
    """Year by year, how many degrees cooler (+) or warmer (-) than the typical Liwa field in the same Landsat pictures.
    Only fields of 3 ha or more have their own reading; a year needs three pictures."""
    th = np.load(CACHE / "thermal.npz")
    cool, yr = th["cool"], np.array([int(str(d)[:4]) for d in th["dates"]])
    rel = cool - nanmed(cool, 0)[None, :]
    years = range(2017, yr.max() + 1)
    per = np.column_stack([np.where(np.isfinite(rel[:, yr == y]).sum(1) >= 3, nanmed(rel[:, yr == y], 1), np.nan) for y in years])
    return {i: [None if not np.isfinite(x) else round(float(x), 1) for x in per[i]] for i in range(n) if np.isfinite(per[i]).sum() >= 4}


def water_need(last: str) -> list:
    """What mature palms needed in each of the past 52 weeks, mm: 0.95 x ET0 (FAO Paper 56), at the centre of the oasis."""
    import httpx
    end = np.datetime64(last)
    r = httpx.get("https://archive-api.open-meteo.com/v1/archive", timeout=90, params={
        "latitude": 23.12, "longitude": 53.78, "start_date": str(end - 370), "end_date": str(end), "daily": "et0_fao_evapotranspiration", "timezone": "Asia/Dubai"})
    r.raise_for_status()
    d = r.json()["daily"]
    e = [(t, v) for t, v in zip(d["time"], d["et0_fao_evapotranspiration"]) if v is not None][-364:]
    return [[e[i + 6][0], round(0.95 * sum(v for _, v in e[i:i + 7]), 1)] for i in range(0, len(e) - 6, 7)]


def main() -> None:
    res = json.loads((CACHE / "result.json").read_text())
    geo = {f["properties"]["id"]: f["geometry"] for f in json.loads((CACHE / "fields.geojson").read_text())["features"]}
    s = np.load(CACHE / "series.npz")
    home = np.load(CACHE / "obs.npz")["home"]
    x, dates = s["x"], res["dates"]
    shown = [i for i, f in enumerate(res["fields"]) if f["status"] != "bare"]
    soil = [(g["geometry"], g["properties"]["c"]) for g in json.loads((OUT / "soil.json").read_text("utf-8"))["features"]]
    from shapely.geometry import Point, shape
    from shapely.strtree import STRtree
    shapes = [shape(g) for g, _ in soil]
    tree = STRtree(shapes)
    feats = []
    for i in shown:
        f = res["fields"][i]
        hit = [k for k in tree.query(Point(f["lon"], f["lat"])) if shapes[k].contains(Point(f["lon"], f["lat"]))]
        p = {k: v for k, v in f.items() if v is not None and k not in ONLY_CSV} | {"k": i // 100, "soil": soil[hit[0]][1] if hit else "unknown"}
        inner = shape(geo[f["id"]]).representative_point()          # a point that is surely inside, for the label and for directions
        p |= {"lon": round(inner.x, 5), "lat": round(inner.y, 5)}
        feats.append({"type": "Feature", "geometry": {"type": geo[f["id"]]["type"], "coordinates": r5(geo[f["id"]]["coordinates"])}, "properties": p})
    (OUT / "fields.json").write_text(json.dumps({"type": "FeatureCollection", "features": feats}, separators=(",", ":")))

    t = (np.array(dates, "datetime64[D]") - np.datetime64("2017-01-01")).astype(float)
    usual = np.column_stack([np.where((b := baseline(x, t, j, res["floor"]))[2] >= 3, b[0], np.nan) for j in range(len(t))])
    spread = np.column_stack([np.where((b := baseline(x, t, j, res["floor"]))[2] >= 3, b[1], np.nan) for j in range(len(t))])
    (OUT / "series").mkdir(exist_ok=True)
    for old in (OUT / "series").glob("*.json"):
        old.unlink()
    (in_map, where), near, warm = inside(), beside(res["fields"]), warmth(len(res["fields"]))
    i1 = lambda v: None if not np.isfinite(v) else int(round(float(v) * 1000))  # noqa: E731
    for k in sorted({i // 100 for i in shown}):
        pack = {}
        for i in (q for q in shown if q // 100 == k):
            j = np.flatnonzero(np.isfinite(x[i]))
            pack[res["fields"][i]["id"]] = {"d": j.tolist(), "v": [i1(v) for v in x[i, j]], "u": [i1(v) for v in usual[i, j]], "s": [i1(v) for v in spread[i, j]], "f": [int(v) for v in s["fl"][i, j]]}
            pack[res["fields"][i]["id"]] |= {k2: v for k2, v in (("in", where.get(i)), ("rk", near.get(i)), ("ht", warm.get(i))) if v}
        (OUT / "series" / f"{k}.json").write_text(json.dumps(pack, separators=(",", ":")))

    fs = [res["fields"][i] for i in shown]
    years = res["years"]
    bands = []
    for n, y in enumerate(years):
        row = {"y": y, "full": 0.0, "part": 0.0, "weak": 0.0, "bare": 0.0}
        for f in fs:
            v = f["yr"][n]
            if v is None or f["status"] in ("crop", "unknown"):
                continue
            row["full" if v >= .75 else "part" if v >= .5 else "weak" if v >= .25 else "bare"] += f["ha"]
        bands.append({k: round(v) if k != "y" else v for k, v in row.items()})
    qc = json.loads((CACHE / "scene_quality.json").read_text())
    weak = [f for f in fs if f["status"] in ("flag", "watch")]
    count = {k: v for k, v in res["counts"].items() if k != "bare"}
    import yaml
    haz = yaml.safe_load((ROOT / "data" / "fao_constants.yaml").read_text("utf-8"))["hazards"]
    a = {"hazards": haz, "built": res["built"], "last": res["last"], "dates": dates, "noise": res["noise"], "floor": res["floor"], "watch_line": res["watch_line"], "hot_line": res["hot_line"], "thermal": res["thermal"], "swing_limit": res["swing_limit"],
         "counts": count, "ha": {k: v for k, v in res["ha"].items() if k != "bare"}, "left_out": res["left_out"] | {"never_green_enough": res["counts"]["bare"], "ha": res["ha"]["bare"]}, "years": bands,
         "gone_by_year": {str(y): sum(f["gone"] == y for f in fs) for y in years}, "backtest": res["backtest"], "coef": res["coef"],
         "trace": json.loads((CACHE / "trace_quality.json").read_text()),
         "change": res["change"], "cluster": {"weak": len(weak), "in_cluster": sum((f["gi"] or 0) <= -1.96 for f in weak)},
         "qc": {"read": len(qc), "kept": sum(q["keep"] for q in qc), "label_wrong": sum(q["offset"] != q["labelled_offset"] for q in qc),
                "points": [[q["date"], q["tile"], round(q["sand_red"], 4), int(q["keep"])] for q in qc if "sand_red" in q]},
         "water": water_need(res["last"]), "inside": in_map}
    (OUT / "analytics.json").write_text(json.dumps(a, separators=(",", ":")))

    # the official blocks alone, and the small summary the home page prints
    word = {"flag": "flag", "unknown": "unknown", "bare": "unknown"}
    off = [f for f in res["fields"] if f["src"] == "official"]
    moc = {f["properties"]["id"]: f for f in json.loads((OUT / "moccae.json").read_text("utf-8"))["features"]}
    (OUT / "blocks.json").write_text(json.dumps({"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": moc[f["id"]]["geometry"], "properties": {"id": f["id"], "ha": f["ha"], "status": word.get(f["status"], "normal"), "ndvi": f["ndvi"], "nb": f["usual"], "z": {"ndvi": f["z"]}, "pass": f["pass"], "flags": ["ndvi_low"] if f["status"] == "flag" else []}} for f in off]}, separators=(",", ":")))
    with np.load(CACHE / "obs.npz") as o:
        d = {k: o[k] for k in ("ndmi", "clear")}
    (OUT / "block").mkdir(exist_ok=True)
    for i, f in enumerate(res["fields"]):           # one record per official block, read by the server's /farms endpoints
        if f["src"] != "official":
            continue
        n4 = lambda v: None if not np.isfinite(v) else round(float(v), 4)  # noqa: E731
        ser = [{"date": dates[j], "ndvi": n4(x[i, j]), "ndmi": n4(d["ndmi"][i, j]), "clear": n4(d["clear"][i, j])} for j in np.flatnonzero(np.isfinite(x[i]))]
        cur = {"ndvi": f["ndvi"], "ndmi": f["ndmi"], "ndvi_baseline": f["usual"], "z": {"ndvi": f["z"], "ndmi": f["zm"]}, "last_satellite_pass": f["pass"], "satellite_source": "sentinel-2",
               "deviation_flags": ["ndvi_low"] if f["status"] == "flag" else [], "status": word.get(f["status"], "normal")}
        (OUT / "block" / f"{f['id']}.json").write_text(json.dumps({"id": f["id"], "area_ha": f["ha"], "centroid": [f["lon"], f["lat"]], "series": ser, "current": cur,
                                                                   "soil": {"category": next((g["properties"]["soil"] for g in feats if g["properties"]["id"] == f["id"]), "unknown"), "source": "EAD Abu Dhabi Soil Survey, SoilSalinity0_50cm"}}, separators=(",", ":")))
    (OUT / "meta.json").write_text(json.dumps({"built": res["built"], "bbox": [53.25, 22.8, 54.4, 23.45], "blocks": len(fs), "ha": round(sum(f["ha"] for f in fs)), "status_counts": count,
                                               "satellite": {"source": "Copernicus Sentinel-2 L2A via Earth Search (AWS)", "dates": res["last"]}}, indent=1))
    cols = ["id", "src", "ha", "lat", "lon", "status", "since", "risk", "loss", "z", "left", "ndvi", "usual", "ndmi", "trend", "p", "gi", "hot", "swing", "gone", "nbase", "pass"]
    with open(OUT / "liwa-fields.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(cols)
        w.writerows([["" if f[c] is None else f[c] for c in cols] for f in fs])
    for p in ("fields.json", "analytics.json", "liwa-fields.csv"):
        print(p, (OUT / p).stat().st_size // 1024, "KB")
    print("series", sum(p.stat().st_size for p in (OUT / "series").glob("*.json")) // 1024, "KB; inside", sum(p.stat().st_size for p in OUT.glob("inside_*.png")) // 1024, "KB")


if __name__ == "__main__":
    main()
