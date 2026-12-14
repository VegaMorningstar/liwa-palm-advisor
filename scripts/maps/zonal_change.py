"""Per-block change since 2019 (zonal statistics), for the dashboard's "Change since 2019" layer.

Reads the same cached cloud-free SAVI composites the change map is cut from (scripts/maps/build_liwa_map.py), rasterises each
block outline onto that grid, and counts, inside the block, the pixels that lost or gained green cover by the same rules as
the map (vegetated in either year, |change| >= CHANGE_MIN). Writes three numbers into each block of site/dash/blocks.json:
  chg      net change in green cover, percentage points of the block's pixels  (gain minus loss)
  chg_loss share of the block's pixels that lost green cover (%)
  chg_gain share that gained (%)
A block with fewer than MIN_PX pixels on this ~18 m grid gets none (too few pixels to say anything). Needs the cache
(.cache/maps/*.npz); no network. Run:  .venv/bin/python scripts/maps/zonal_change.py
"""
from __future__ import annotations
import json, math, sys, warnings
from pathlib import Path
import numpy as np
from rasterio import features
from rasterio.transform import from_bounds
from shapely.geometry import shape
from shapely.ops import transform as shp_transform
from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "maps"))
import build_liwa_map as B  # noqa: E402  (grid, tile maths and the design parameters stay in one place)

MIN_PX = 4
warnings.filterwarnings("ignore", category=DeprecationWarning)


def main():
    meta = json.loads((ROOT / "site/maps/liwa/meta.json").read_text(encoding="utf-8"))
    cache = ROOT / ".cache" / "maps"
    f_now = cache / ("s2_now_" + "_".join(meta["now"]["dates"]) + "_6912x4352.npz")
    f_then = cache / ("s2_then_" + "_".join(meta["then"]["dates"]) + "_6912x4352.npz")
    now, then = np.load(f_now)["sv"].astype("float32"), np.load(f_then)["sv"].astype("float32")
    tx0, ty0, tx1, ty1 = B.tile_range(B.ZMAX)
    b = (B.tile_bounds(tx0, ty1, B.ZMAX)[0], B.tile_bounds(tx0, ty1, B.ZMAX)[1], B.tile_bounds(tx1, ty0, B.ZMAX)[2], B.tile_bounds(tx1, ty0, B.ZMAX)[3])
    h, w = now.shape
    T = from_bounds(*b, w, h)
    d = now - then
    veg = (np.nan_to_num(now, nan=-1) >= B.VEG_MIN) | (np.nan_to_num(then, nan=-1) >= B.VEG_MIN)
    loss = veg & (np.nan_to_num(d) <= -B.CHANGE_MIN)
    gain = veg & (np.nan_to_num(d) >= B.CHANGE_MIN)
    tr = Transformer.from_crs(4326, 3857, always_xy=True).transform
    path = ROOT / "site/dash/blocks.json"
    blocks = json.loads(path.read_text(encoding="utf-8"))
    n_ok = 0
    for f in blocks["features"]:
        p = f["properties"]
        for k in ("chg", "chg_loss", "chg_gain"):
            p.pop(k, None)
        g = shp_transform(tr, shape(f["geometry"]))
        m = features.rasterize([(g, 1)], out_shape=(h, w), transform=T, fill=0, all_touched=False).astype(bool)
        n = int(m.sum())
        if n < MIN_PX:
            continue
        l, ga = int((m & loss).sum()), int((m & gain).sum())
        p["chg_loss"], p["chg_gain"], p["chg"] = round(100 * l / n, 1), round(100 * ga / n, 1), round(100 * (ga - l) / n, 1)
        n_ok += 1
    path.write_text(json.dumps(blocks, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    dm = ROOT / "site/dash/meta.json"
    m2 = json.loads(dm.read_text(encoding="utf-8"))
    px_m = math.sqrt(meta["totals"]["pixel_km2"]) * 1000
    m2["change"] = {"then": meta["then"]["dates"][0][:4], "now": meta["now"]["dates"][0][:4], "pixel_m": round(px_m, 1), "min_px": MIN_PX,
                    "rule": f"vegetated in either year (SAVI >= {B.VEG_MIN}) and |change in SAVI| >= {B.CHANGE_MIN}; counted over the block's pixels"}
    dm.write_text(json.dumps(m2, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    vals = [f["properties"]["chg"] for f in blocks["features"] if "chg" in f["properties"]]
    print(f"{n_ok}/{len(blocks['features'])} blocks with change numbers; net change min {min(vals)}, median {sorted(vals)[len(vals)//2]}, max {max(vals)}")


if __name__ == "__main__":
    main()
