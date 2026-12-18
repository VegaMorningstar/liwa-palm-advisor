"""Step 6. Redraw the plant-cover and change layers of the Real map (proof page) from the corrected mosaics.

The first version of those layers subtracted Sentinel-2's 0.1 offset from pictures that had already had it removed
(see cube.offset_from_sand), which overstated both the green and the loss. This uses the sand-checked winter mosaics of
2019 and 2026 instead. The satellite photo and the height tiles are unchanged.

    python scripts/farmwatch/real_map.py
"""
from __future__ import annotations

import json
import math
import sys
from datetime import date
from pathlib import Path

import numpy as np
from cube import CACHE, CRS, ROOT, TILES, TRANSFORM
from PIL import Image
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "maps"))
import build_liwa_map as B  # noqa: E402
import enhance_change  # noqa: E402

B.CHANGE_MIN = 0.05     # four times the picture-to-picture noise of a field (0.012)
THEN, NOW = 2019, 2026


def pyramid(a: np.ndarray) -> dict:
    lv = {B.ZMAX: a}
    for z in range(B.ZMAX - 1, B.ZMIN - 1, -1):
        lv[z] = B.downsample(lv[z + 1])
    return lv


def veg(p: np.ndarray):
    return None if not np.any(np.nan_to_num(p, nan=-1) >= B.VEG_MIN) else Image.fromarray(B.veg_rgba(p), "RGBA")


def change(p: np.ndarray):
    r = B.change_rgba(p[..., 0], p[..., 1])[0]
    return None if not r[..., 3].any() else Image.fromarray(r, "RGBA")


def still(layer: str, name: str) -> None:
    """The flat picture shown when a device cannot draw the map: four by three tiles at zoom 10, around the crescent."""
    z = 10
    x0, _, x1, _ = B.tile_range(z)
    cx = (x0 + x1) // 2
    _, y0, _, y1 = B.tile_range(z)
    im = Image.new("RGB", (1024, 768), (90, 90, 90))
    for i in range(4):
        for j in range(3):
            t = f"{z}/{cx - 2 + i}/{(y0 + y1) // 2 - 1 + j}"
            sat = B.OUT / "satellite" / f"{t}.webp"
            if not sat.exists():
                continue
            a = Image.open(sat).convert("RGBA")
            if layer == "change":
                a = a.convert("L").point(lambda v: v * 0.45).convert("RGBA")
            o = B.OUT / layer / f"{t}.png"
            if layer != "satellite" and o.exists():
                a.alpha_composite(Image.open(o).convert("RGBA"))
            im.paste(a.convert("RGB"), (i * 256, j * 256))
    im.resize((1200, 900), Image.LANCZOS).save(B.OUT / name, quality=82)


def main() -> None:
    tx0, ty0, tx1, ty1 = B.tile_range(B.ZMAX)
    b = (B.tile_bounds(tx0, ty1, B.ZMAX)[0], B.tile_bounds(tx0, ty1, B.ZMAX)[1], B.tile_bounds(tx1, ty0, B.ZMAX)[2], B.tile_bounds(tx1, ty0, B.ZMAX)[3])
    w, h = (tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256

    def grid(y: int) -> np.ndarray:
        out = np.full((h, w), np.nan, "float32")
        reproject(np.load(CACHE / f"winter_{y}.npz")["savi"], out, src_transform=TRANSFORM, src_crs=CRS, dst_transform=from_bounds(*b, w, h), dst_crs=3857,
                  src_nodata=np.nan, dst_nodata=np.nan, resampling=Resampling.bilinear)
        return out
    now, then = grid(NOW), grid(THEN)
    k = math.cos(math.radians((B.BBOX[1] + B.BBOX[3]) / 2))
    px = ((b[2] - b[0]) / w * k) * ((b[3] - b[1]) / h * k) / 1e6
    _, d, any_veg = B.change_rgba(now, then)
    totals = {"pixel_km2": px, "vegetated_km2_now": float(np.nansum(now >= B.VEG_MIN) * px), "vegetated_km2_then": float(np.nansum(then >= B.VEG_MIN) * px),
              "loss_km2": float(np.sum(any_veg & (np.nan_to_num(d) <= -B.CHANGE_MIN)) * px), "gain_km2": float(np.sum(any_veg & (np.nan_to_num(d) >= B.CHANGE_MIN)) * px)}
    pn, pt = pyramid(now), pyramid(then)
    B.write_tiles("vegetation", pn, veg, "png", tx0, ty0)
    B.write_tiles("vegetation_then", pt, veg, "png", tx0, ty0)
    B.write_tiles("change", {z: np.dstack([pn[z], pt[z]]) for z in pn}, change, "png", tx0, ty0)

    scenes = json.loads((CACHE / "scenes.json").read_text())

    def used(y: int) -> dict:
        ss = [s for t in TILES for s in sorted((s for s in scenes[t] if f"{y}-10-01" <= s["date"] <= f"{y}-12-20"), key=lambda s: s["cloud"])[:2]]
        return {"dates": sorted({s["date"] for s in ss}), "mgrs_tiles": list(TILES), "items": sorted(s["id"] for s in ss)}
    f = B.OUT / "meta.json"
    meta = json.loads(f.read_text())
    meta |= {"built": date.today().isoformat(), "now": used(NOW), "then": used(THEN), "veg_min_savi": B.VEG_MIN, "change_min_savi": B.CHANGE_MIN, "totals": totals,
             "method": "Sentinel-2 L2A (Earth Search, AWS), reflectance offset checked against bare sand in every scene. SAVI (L=0.5), the lower of the two "
                       "clearest dates of each tile and season. Shows vegetation, not soil salt."}
    meta.pop("change_enhanced", None)
    f.write_text(json.dumps(meta, indent=1))
    enhance_change.main()
    for layer, name in (("satellite", "still-sat.jpg"), ("vegetation", "still-veg.jpg"), ("change", "still-chg.jpg")):
        still(layer, name)
    print({k: round(v, 1) for k, v in totals.items()}, meta["now"]["dates"], meta["then"]["dates"])


if __name__ == "__main__":
    main()
