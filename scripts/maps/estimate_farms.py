"""Provisional farm patches estimated from the Sentinel-2 vegetation picture, for farms the 2018 MOCCAE map does not outline.

This is an estimate, not a boundary. It takes the same cloud-free SAVI composite the Real map uses ("now"), marks pixels that are
vegetated (SAVI >= VEG_MIN), closes small gaps between palm rows, removes everything that falls on a MOCCAE block, and keeps
what is left if it is big and wide enough to be cultivated land (not a roadside tree line). Over 100 ha it is joined-up land, several farms run together, and is marked "area" instead of "patch". Writes
site/dash/estimated.json. The dashboard draws these with a different outline, never colours them by status, never gives them a
reading, and says in the legend and on click that they are estimated from imagery and not an official boundary.

Needs the cache (.cache/maps/*.npz), no network.   Run:  .venv/bin/python scripts/maps/estimate_farms.py
"""
from __future__ import annotations
import json, sys
from pathlib import Path
import numpy as np
from rasterio import features
from rasterio.transform import from_bounds
import shapely
from shapely.geometry import shape, mapping
from shapely.ops import transform as shp_transform
from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "maps"))
import build_liwa_map as B  # noqa: E402

MIN_HA = 3.0          # smaller than this is not worth outlining as a farm
MIN_WIDTH_M = 60.0    # narrower than this is a tree line or a canal edge, not a field
CLOSE_PX = 1          # gap closing between palm rows, in pixels (about 18 m)
MAX_HA = 100.0        # larger than this is joined-up vegetation (several farms, shelter belts): kept, but marked kind "area", not "patch"
GROUND_PX_M = 17.6    # ground size of one pixel at this latitude (see Data and methods)


def shift_or(a, k):
    out = a.copy()
    for dy in range(-k, k + 1):
        for dx in range(-k, k + 1):
            out |= np.roll(np.roll(a, dy, 0), dx, 1)
    return out


def shift_and(a, k):
    out = a.copy()
    for dy in range(-k, k + 1):
        for dx in range(-k, k + 1):
            out &= np.roll(np.roll(a, dy, 0), dx, 1)
    return out


def main():
    meta = json.loads((B.OUT / "meta.json").read_text(encoding="utf-8"))
    f = ROOT / ".cache" / "maps" / ("s2_now_" + "_".join(meta["now"]["dates"]) + "_6912x4352.npz")
    sv = np.load(f)["sv"].astype("float32")
    h, w = sv.shape
    tx0, ty0, tx1, ty1 = B.tile_range(B.ZMAX)
    bb = (B.tile_bounds(tx0, ty1, B.ZMAX)[0], B.tile_bounds(tx0, ty1, B.ZMAX)[1], B.tile_bounds(tx1, ty0, B.ZMAX)[2], B.tile_bounds(tx1, ty0, B.ZMAX)[3])
    T = from_bounds(*bb, w, h)
    veg = np.nan_to_num(sv, nan=-1) >= B.VEG_MIN
    veg = shift_and(shift_or(veg, CLOSE_PX), CLOSE_PX)                    # close the gaps between rows
    to3857 = Transformer.from_crs(4326, 3857, always_xy=True).transform
    blocks = json.loads((ROOT / "site/dash/blocks.json").read_text(encoding="utf-8"))["features"]
    bg = [shp_transform(to3857, shape(b["geometry"])) for b in blocks]
    on_block = features.rasterize([(g.buffer(30), 1) for g in bg], out_shape=(h, w), transform=T, fill=0).astype(bool)
    veg &= ~on_block
    k = 1 / (np.cos(np.radians(23.1)) ** 2)   # web-mercator area stretch, undone below by using ground sizes
    polys = []
    for geom, val in features.shapes(veg.astype("uint8"), mask=veg, transform=T, connectivity=8):
        g = shape(geom)
        ha = g.area / k / 1e4
        if ha < MIN_HA:
            continue
        if g.buffer(-MIN_WIDTH_M / 2 * (1 / np.cos(np.radians(23.1)))).is_empty:
            continue
        polys.append(g.simplify(15, preserve_topology=True))
    inv = Transformer.from_crs(3857, 4326, always_xy=True).transform
    feats = []
    for i, g in enumerate(sorted(polys, key=lambda p: -p.area), 1):
        gg = shapely.make_valid(shapely.set_precision(shp_transform(inv, g), 1e-5))   # 1 m grid, still a valid polygon
        if gg.geom_type not in ("Polygon", "MultiPolygon") or gg.is_empty:
            continue
        ha = g.area / k / 1e4
        m = mapping(gg)
        feats.append({"type": "Feature", "geometry": {"type": m["type"], "coordinates": json.loads(json.dumps(m["coordinates"], default=float))},
                      "properties": {"id": f"e{i:04d}", "ha": round(float(ha), 1), "kind": "area" if ha > MAX_HA else "patch"}})
    out = {"type": "FeatureCollection", "features": feats,
           "note": f"Estimated from the Sentinel-2 vegetation picture ({meta['now']['dates'][-1][:4]}): vegetated (SAVI >= {B.VEG_MIN}), gaps closed, "
                   f"not on a MOCCAE block, at least {MIN_HA:.0f} ha and {MIN_WIDTH_M:.0f} m wide; over {MAX_HA:.0f} ha it is marked as an area of several farms run together. Not an official boundary."}
    p = ROOT / "site/dash/estimated.json"
    p.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    tot = sum(f["properties"]["ha"] for f in feats)
    print(f"{len(feats)} patches, {tot:.0f} ha total (MOCCAE blocks: {sum(b['properties']['ha'] for b in blocks):.0f} ha); {p.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
