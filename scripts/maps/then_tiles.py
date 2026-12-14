"""Plant-cover tiles for the "then" period (2019), cut from the cached SAVI composite, for the dashboard's compare slider.

Same colours, thresholds and tile grid as the "now" vegetation layer in build_liwa_map.py, so the two can sit one above the
other and differ only by what changed on the ground. Needs the cache (.cache/maps/*.npz); no network.
Run:  .venv/bin/python scripts/maps/then_tiles.py
"""
from __future__ import annotations
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "maps"))
import build_liwa_map as B  # noqa: E402


def main():
    meta = json.loads((B.OUT / "meta.json").read_text(encoding="utf-8"))
    f = ROOT / ".cache" / "maps" / ("s2_then_" + "_".join(meta["then"]["dates"]) + "_6912x4352.npz")
    then = np.load(f)["sv"].astype("float32")
    tx0, ty0, _, _ = B.tile_range(B.ZMAX)
    lv = {B.ZMAX: then}
    for z in range(B.ZMAX - 1, B.ZMIN - 1, -1):
        lv[z] = B.downsample(lv[z + 1])
    B.write_tiles("vegetation_then", lv,
                  lambda p: None if not np.any(np.nan_to_num(p, nan=-1) >= B.VEG_MIN) else Image.fromarray(B.veg_rgba(p), "RGBA"), "png", tx0, ty0)


if __name__ == "__main__":
    main()
