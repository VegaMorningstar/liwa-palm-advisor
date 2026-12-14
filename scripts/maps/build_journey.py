"""Textures and a height grid for chapter 1 of the 3D journey ("Liwa from space").

Reads the map tiles that scripts/maps/build_liwa_map.py made (site/maps/liwa/), so it uses the
same real data: the Sentinel-2 composite (true colour, green plants, change since 2019) and the
Copernicus DEM. Writes site/maps/liwa/journey/:
  sat.jpg, veg.jpg, chg.jpg   2048 px wide, Web Mercator, cropped to the map's bounding box
  heights.bin                 Uint16 little-endian, metres * 10, row 0 = north
  journey.json                grid size, height range, bbox, and the close-up point (u, v)
Like the tiles, these files are generated and not committed (see .gitignore).
Run: .venv/bin/python scripts/maps/build_journey.py
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance

ROOT = Path(__file__).resolve().parents[2]
TILES = ROOT / "site" / "maps" / "liwa"
OUT = TILES / "journey"
TEX_Z, DEM_Z, TEX_W, GRID_W = 12, 10, 2048, 256


def px(lon, lat, z):
    """Global Web Mercator pixel coordinates at zoom z (256 px tiles)."""
    n = 256 * 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def mosaic(layer, z, bbox, ext, mode):
    x0, y0 = px(bbox[0], bbox[3], z)
    x1, y1 = px(bbox[2], bbox[1], z)
    tx0, ty0, tx1, ty1 = int(x0 // 256), int(y0 // 256), int(x1 // 256), int(y1 // 256)
    img = Image.new(mode, ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256), (0, 0, 0, 0) if mode == "RGBA" else 0)
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            f = TILES / layer / str(z) / str(tx) / f"{ty}.{ext}"
            if f.exists():
                img.paste(Image.open(f).convert(mode), ((tx - tx0) * 256, (ty - ty0) * 256))
    box = (round(x0 - tx0 * 256), round(y0 - ty0 * 256), round(x1 - tx0 * 256), round(y1 - ty0 * 256))
    return img.crop(box)


def main():
    meta = json.loads((TILES / "meta.json").read_text())
    bbox = meta["bbox"]
    OUT.mkdir(parents=True, exist_ok=True)

    sat = mosaic("satellite", TEX_Z, bbox, "webp", "RGB")
    h = round(sat.height * TEX_W / sat.width)
    sat = sat.resize((TEX_W, h), Image.LANCZOS)
    # Outside the satellite swath the tiles are empty (black). Fill those pixels with the median
    # sand colour so the 3D terrain has no hole; this area is far from the farms and is not data.
    arr = np.asarray(sat).astype(np.int16)
    empty = arr.sum(axis=2) < 24
    if empty.any():
        sand = np.median(arr[~empty], axis=0).astype(np.uint8)
        arr = arr.astype(np.uint8); arr[empty] = sand
        sat = Image.fromarray(arr)
    sat.save(OUT / "sat.jpg", quality=84, optimize=True, progressive=True)
    base = ImageEnhance.Brightness(ImageEnhance.Color(sat).enhance(0.15)).enhance(1.08).convert("RGBA")
    # The change picture sits on a darker, flat grey so the thin ribbon of changed palms stands out (see enhance_change.py).
    base_chg = ImageEnhance.Brightness(ImageEnhance.Color(sat).enhance(0.0)).enhance(0.6).convert("RGBA")
    for layer, name in (("vegetation", "veg"), ("change", "chg")):
        over = mosaic(layer, TEX_Z, bbox, "png", "RGBA").resize((TEX_W, h), Image.LANCZOS)
        Image.alpha_composite(base_chg if name == "chg" else base, over).convert("RGB").save(OUT / f"{name}.jpg", quality=84, optimize=True, progressive=True)

    dem = mosaic("terrain", DEM_Z, bbox, "png", "RGB")
    a = np.asarray(dem, dtype=np.float64)
    hm = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    gh = round(GRID_W * hm.shape[0] / hm.shape[1])
    small = np.asarray(Image.fromarray(hm.astype(np.float32), mode="F").resize((GRID_W, gh), Image.BILINEAR))
    small = np.clip(small, 0, 6000)
    (np.round(small * 10).astype("<u2")).tofile(OUT / "heights.bin")

    fx, fy = px(meta["focus"]["lon"], meta["focus"]["lat"], 20)
    bx0, by0 = px(bbox[0], bbox[3], 20)
    bx1, by1 = px(bbox[2], bbox[1], 20)
    lat0 = (bbox[1] + bbox[3]) / 2
    info = {
        "grid": [GRID_W, gh], "tex": [TEX_W, h], "bbox": bbox,
        "h_min": round(float(small.min()), 1), "h_max": round(float(small.max()), 1),
        "width_km": round((bbox[2] - bbox[0]) * 111.32 * math.cos(math.radians(lat0)), 2),
        "height_km": round((bbox[3] - bbox[1]) * 110.57, 2),
        "focus_uv": [round((fx - bx0) / (bx1 - bx0), 4), round((fy - by0) / (by1 - by0), 4)],
        "sources": meta["credits"],
    }
    (OUT / "journey.json").write_text(json.dumps(info, indent=1) + "\n")
    print(json.dumps(info))
    for f in sorted(OUT.iterdir()):
        print(f.name, f.stat().st_size)


if __name__ == "__main__":
    main()
