"""Step 3. One number per field per scene, after quality control.

Quality control uses the desert: 40,000 bare-sand pixels that never had plants. Sand does not change, so any scene in
which the sand is too bright, too dark or too green has haze, dust or a processing fault, and is dropped.
Each field is read from one satellite orbit only, so the viewing angle is the same in every picture.

    python scripts/farmwatch/observe.py   ->  .cache/farmwatch/{obs.npz, scene_quality.json}
"""
from __future__ import annotations

import json
import zipfile

import numpy as np
from cube import CACHE, GREEN, SIDE, TILES, offset_from_sand, origin, refl, tile_offset
from scipy import ndimage as nd

KEYS = ("ndvi", "ndmi", "savi", "green", "clear")
MIN_CLEAR = 0.7


def tile_mask(tile: str, shape: tuple[int, int], scene: dict) -> np.ndarray:
    oy, ox = tile_offset(origin(scene))
    m = np.zeros(shape, bool)
    m[max(oy, 0):oy + SIDE, max(ox, 0):ox + SIDE] = True
    return m


def main() -> None:
    scenes = json.loads((CACHE / "scenes.json").read_text())
    m = np.load(CACHE / "mask.npz")
    lab = np.load(CACHE / "labels.npy")
    take = np.flatnonzero(m["farm"] | m["sand"])
    L, sand = lab.flat[take], m["sand"].flat[take]
    n = int(lab.max())
    idx = np.arange(1, n + 1)
    in_tile = {t: tile_mask(t, lab.shape, scenes[t][0]).flat[take] for t in TILES}
    cnt = np.bincount(L, minlength=n + 1)[1:]
    first = np.bincount(L, weights=in_tile[TILES[0]], minlength=n + 1)[1:] >= cnt      # fully inside the first tile?
    home = np.where(first, 0, 1)

    raw, dropped = [], []
    for ti, t in enumerate(TILES):
        # only file blocks near farms were downloaded, so some sand pixels are never read: do not count them as hidden by cloud
        some = [f for s in scenes[t][::6] if (f := CACHE / "px" / f"{s['date']}_{t}.npz").exists() and zipfile.is_zipfile(f)]
        readable = sand & in_tile[t] & np.any([np.load(f)["red"] > 0 for f in some], axis=0)
        for s in scenes[t]:
            f = CACHE / "px" / f"{s['date']}_{t}.npz"
            if not f.exists() or not zipfile.is_zipfile(f):
                continue
            d = np.load(f)
            here = in_tile[t] & (d["red"] > 0)
            red_dn, scl = d["red"], d["scl"]
            try:
                off = offset_from_sand(red_dn[here & sand], scl[here & sand])       # the sand sample only: no plants in it at all
            except ValueError as e:
                print(s["date"], t, "dropped:", e, flush=True)
                dropped.append({"date": s["date"], "tile": t, "offset": 0, "labelled_offset": 0, "cloud": s["cloud"], "keep": False, "why": str(e)})
                continue
            red, nir, sw = (refl(d[b], off) for b in ("red", "nir", "swir16"))
            ok = here & np.isin(scl, (4, 5)) & (red > 0) & (nir > 0) & (sw > 0)
            sd = sand & ok
            q = {"date": s["date"], "tile": t, "offset": off, "labelled_offset": s["bands"]["red"]["offset"], "labelled_applied": s["offset_applied"],
                 "cloud": s["cloud"], "sand_seen": round(float(sd.sum() / max(1, readable.sum())), 3)}
            if sd.sum() > 500:
                q |= {"sand_red": float(np.median(red[sd])), "sand_nir": float(np.median(nir[sd])), "sand_swir": float(np.median(sw[sd])),
                      "sand_ndvi": float(np.median((nir[sd] - red[sd]) / (nir[sd] + red[sd])))}
            raw.append((ti, q, ok, red, nir, sw))

    # a scene is judged against the usual look of the sand in its own calendar month (the sun's height changes it a little)
    for ti in (0, 1):
        qs = [r[1] for r in raw if r[0] == ti and "sand_red" in r[1]]
        for k, floor in (("sand_red", 0.010), ("sand_ndvi", 0.006)):
            v = np.array([q[k] for q in qs])
            mon = np.array([int(q["date"][5:7]) for q in qs])
            for q, x, mo in zip(qs, v, mon):
                near = v[np.minimum((mon - mo) % 12, (mo - mon) % 12) <= 1]
                med = np.median(near)
                q[k + "_dev"] = round(float((x - med) / max(1.4826 * np.median(abs(near - med)), floor)), 2)
    for r in raw:
        q = r[1]
        q["keep"] = bool("sand_red" in q and q["sand_seen"] > 0.6 and abs(q["sand_red_dev"]) <= 4 and abs(q["sand_ndvi_dev"]) <= 4)

    good = [r for r in raw if r[1]["keep"]]
    dates = sorted({r[1]["date"] for r in good})
    out = {k: np.full((n, len(dates)), np.nan, "float32") for k in KEYS}
    for ti, q, ok, red, nir, sw in good:
        j = dates.index(q["date"])
        mine = np.flatnonzero(home == ti)
        use = ok & (L > 0)
        clear = np.bincount(L[use], minlength=n + 1)[1:] / np.maximum(cnt, 1)
        ndvi, ndmi, savi = (nir - red) / (nir + red), (nir - sw) / (nir + sw), 1.5 * (nir - red) / (nir + red + 0.5)
        med = {k: nd.median(v[use], L[use], idx) for k, v in (("ndvi", ndvi), ("ndmi", ndmi), ("savi", savi))}
        med["green"] = nd.mean((savi[use] >= GREEN).astype("float32"), L[use], idx)
        possible = (med["ndvi"] > -0.05) & (med["ndvi"] < 0.95)        # land here reads 0.05 to 0.9: anything else is a broken reading
        for k, v in med.items():
            v = np.where((clear >= MIN_CLEAR) & possible, v, np.nan)
            out[k][mine, j] = v[mine]
        out["clear"][mine, j] = clear[mine]
    np.savez_compressed(CACHE / "obs.npz", dates=np.array(dates), home=home, **out)
    qs = [r[1] for r in raw] + dropped
    (CACHE / "scene_quality.json").write_text(json.dumps(qs, indent=1))
    kept = [q for q in qs if q["keep"]]
    for k in ("sand_red", "sand_nir", "sand_swir"):
        v = np.array([q[k] for q in kept])
        print(k, "median", round(float(np.median(v)), 4), "cv %", round(float(v.std() / v.mean() * 100), 2))
    print(len(qs), "scenes read,", len(kept), "kept; metadata offset wrong in", sum(q["offset"] != q["labelled_offset"] for q in qs),
          "; applied-flag wrong in", sum((q["offset"] == 0) != bool(q.get("labelled_applied")) and q["labelled_offset"] != 0 for q in qs))
    print("field-dates with a value:", round(float(np.isfinite(out["ndvi"]).mean()), 3))


if __name__ == "__main__":
    main()
