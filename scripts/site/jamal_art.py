"""Jamal's pictures, from the rendered originals in scripts/site/art/src/ (main.png and the 4 x 3 expression sheet).

Each picture is cut out cleanly (the background removal left a soft yellow-white fringe and loose specks): only solid
parts are kept, small specks dropped (the love hearts stay), the edge pulled in and softened. Every mood is set on the
same canvas, bottom-aligned and centred, so he stands in the same place in his circle whatever his face.
Writes scripts/site/art/jamal.png and jamal-<mood>.png; build_site.py makes them small for the page.

    python scripts/site/jamal_art.py
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as nd

ART = Path(__file__).parent / "art"
SRC = ART / "src"
SIDE = 640
# cell (row, column) on the sheet -> the mood it plays; the angry, worried and nervous faces are not used by a guide
MOODS = {(0, 0): "bye", (0, 1): "peek", (0, 2): "surprised", (0, 3): "think", (1, 0): "happy",
         (1, 3): "sleepy", (2, 0): "love", (2, 2): "hello", (2, 3): "cool"}


def clean(im: Image.Image) -> Image.Image:
    a = np.asarray(im.getchannel("A")).astype(float)
    rgb = np.asarray(im.convert("RGB")).astype(float)
    solid = a > 200
    lab, n = nd.label(solid)
    if n:
        sizes = nd.sum(solid, lab, range(1, n + 1))
        keep = np.isin(lab, 1 + np.flatnonzero(sizes >= max(sizes.max() * 0.004, 60)))
    else:
        keep = solid
    keep = nd.binary_fill_holes(keep)
    keep = nd.binary_erosion(keep, iterations=2)
    alpha = nd.gaussian_filter(keep.astype(float), 0.9) * 255
    out = np.dstack([rgb, alpha]).clip(0, 255).astype(np.uint8)
    im = Image.fromarray(out, "RGBA")
    return im.crop(im.getbbox())


def place(im: Image.Image) -> Image.Image:
    """Same canvas for every mood: as wide as tall, the picture bottom-aligned and centred."""
    w, h = im.size
    s = SIDE / max(w, h)
    im = im.resize((round(w * s), round(h * s)), Image.LANCZOS)
    can = Image.new("RGBA", (SIDE, SIDE), (0, 0, 0, 0))
    can.paste(im, ((SIDE - im.width) // 2, SIDE - im.height), im)
    return can


# holiday looks, from the holiday sheet (stickers peeking over a speech bubble; the bubble is cut away below his paws).
# Christmas: the holiday set (src/christmas.png), every mood in a Santa hat and scarf, peeking over a speech bubble
# that is cut away below his paws. At rest he sits with gifts and a tree. Angry, worried and nervous are not used.
HOLIDAY = {(0, 0): "xmas-bye", (0, 1): "xmas-peek", (0, 2): "xmas-surprised", (0, 3): "xmas-think", (1, 0): "xmas-happy",
           (1, 3): "xmas-sleepy", (2, 0): "xmas-love", (2, 2): "xmas-hello", (2, 3): "xmas-idle"}


def stickers(path: Path, cells: dict) -> dict:
    """Cut stickers from a 4 x 3 sheet. They are not on an exact grid (an ear or a paw reaches into the next cell), so
    each is found as a shape: every solid piece goes to the cell its centre falls in."""
    sheet = Image.open(path).convert("RGBA")
    W, H = sheet.size
    a = np.asarray(sheet.getchannel("A")) > 200
    lab, n = nd.label(a)
    cents = nd.center_of_mass(a, lab, range(1, n + 1))
    sizes = nd.sum(a, lab, range(1, n + 1))
    cell_of = {i + 1: (int(cy // (H / 3)), int(cx // (W / 4))) for i, (cy, cx) in enumerate(cents) if sizes[i] >= 60}
    arr = np.asarray(sheet).copy()
    out = {}
    for rc, name in cells.items():
        own = np.isin(lab, [k for k, v in cell_of.items() if v == rc])
        own = nd.binary_dilation(own, iterations=3)          # keep the soft edge round its own pieces
        one = arr.copy()
        one[..., 3] = np.where(own, one[..., 3], 0)
        im = Image.fromarray(one, "RGBA")
        out[name] = im.crop(im.getbbox())
    return out


def above_bubble(im: Image.Image) -> Image.Image:
    """Keep him and his paws, drop the speech bubble he leans on: cut a little below the bubble's top edge (the first
    row, past the middle, that is mostly the bubble's cream)."""
    a = np.asarray(im).astype(int)
    cream = (a[..., 0] > 225) & (a[..., 1] > 212) & (a[..., 2] > 175) & (a[..., 3] > 200)
    share = cream.mean(axis=1)
    h = im.height
    rows = [y for y in range(h // 2, h) if share[y] > 0.45]
    cut = (rows[0] + round(h * 0.05)) if rows else h
    return im.crop((0, 0, im.width, cut))


def main() -> None:
    place(clean(Image.open(SRC / "main.png").convert("RGBA"))).save(ART / "jamal.png", optimize=True)
    # the stickers are not on an exact grid (an ear or a paw reaches into the next cell), so each one is found as a shape:
    # every solid piece goes to the cell its centre falls in, and the sticker is cut from the sheet with only its own pieces
    for mood, im in stickers(SRC / "sheet.png", MOODS).items():
        place(clean(im)).save(ART / f"jamal-{mood}.png", optimize=True)
        print("wrote", mood)
    for name, im in stickers(SRC / "christmas.png", HOLIDAY).items():
        place(clean(above_bubble(im))).save(ART / f"jamal-{name}.png", optimize=True)
        print("wrote", name)


if __name__ == "__main__":
    main()
