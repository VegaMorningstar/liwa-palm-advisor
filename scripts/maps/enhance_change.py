"""Legibility pass for the "change since 2019" tiles (run once after build_liwa_map.py).

The real change is a thin ribbon of palms in a huge desert, so at screen size a changed pixel is a single speck and the
picture reads as noise. This grows each changed pixel into its neighbours (1 pixel at z12-13, 2 at lower zooms) and raises
the colour strength. It does not change WHICH pixels changed or in which direction: no pixel is coloured that was not,
and orange stays loss and blue stays gain. Marks meta.json so a second run does nothing.

    .venv/bin/python scripts/maps/enhance_change.py
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance

OUT = Path(__file__).resolve().parents[2] / "site" / "maps" / "liwa"


def grow(rgba: np.ndarray, passes: int) -> np.ndarray:
    a = rgba.copy()
    for _ in range(passes):
        src = a.copy()
        empty = src[..., 3] == 0
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                sh = np.roll(np.roll(src, dy, axis=0), dx, axis=1)
                take = empty & (a[..., 3] == 0) & (sh[..., 3] > 0)
                a[take] = sh[take]
    return a


def main() -> int:
    meta_p = OUT / "meta.json"
    meta = json.loads(meta_p.read_text())
    if meta.get("change_enhanced"):
        print("already enhanced")
        return 0
    n = 0
    for p in sorted((OUT / "change").glob("*/*/*.png")):
        z = int(p.parts[-3])
        im = Image.open(p).convert("RGBA")
        a = np.asarray(im).copy()
        a = grow(a, 1 if z >= 12 else 2)
        rgb = ImageEnhance.Color(Image.fromarray(a[..., :3])).enhance(1.6)
        rgb = ImageEnhance.Contrast(rgb).enhance(1.15)
        out = np.dstack([np.asarray(rgb), np.where(a[..., 3] > 0, 255, 0).astype("uint8")])
        Image.fromarray(out, "RGBA").save(p, optimize=True)
        n += 1
    meta["change_enhanced"] = {"grow_px": "1 (z12-13), 2 (lower)", "colour": "saturation x1.6, contrast x1.15", "note": "legibility only: same pixels, same direction"}
    meta_p.write_text(json.dumps(meta, indent=1))
    print("tiles", n)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
