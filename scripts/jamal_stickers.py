"""Cut Jamal's sticker sheet into the bot's stickers (src/advisor/bot/media/*.webp).

Sheet 1 (assets/stickers/jamal_sheet_1.png, 4 x 3, transparent) is split into its twelve stickers (see split()); the faint
speckle round them is cleared. Sheet 2 (jamal_sheet_2.png, 4 x 4, on flat dark grey, made from prompt-set-2.md) is keyed off its
background (see split_flat()); sheet 3 (jamal_sheet_3.png, from prompt-set-3.md) the same way. A few of
sheet 3's also go to the owner app (src/advisor/owner/static/stickers/, 256 px) for its empty and error states. Each sticker is then fitted into 512 x 512 with a small margin, as WhatsApp asks of a sticker, and saved as WebP (under 100 KB).

  .venv/bin/python scripts/jamal_stickers.py      (then build the site: the website and the owner app's demo use the same files)
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage
from skimage.segmentation import watershed

ROOT = Path(__file__).resolve().parents[1]
SHEET = ROOT / "assets" / "stickers" / "jamal_sheet_1.png"
OUT = ROOT / "src" / "advisor" / "bot" / "media"
ROWS = [(0, 414), (414, 822), (822, 1254)]          # the empty bands between the rows of the sheet
# reading order, row by row: what each sticker shows, and the file(s) it becomes
CELLS = [
    ["hello", "welcome", "meter", "check"],          # waving by a palm; laughing hello; the four steps of a reading; "is that right?" with the meter
    ["happy", "wash", "water", "careful"],           # thumbs up; watering the palm's roots; hugging a drop; "!" with the meter
    ["heat", "pest", "satellite", "thanks"],         # hot sun; magnifier on the trunk; cheering under the satellite; hand on heart
]
SHEET2 = ROOT / "assets" / "stickers" / "jamal_sheet_2.png"
CELLS2 = [
    ["rain", "sandstorm", "cold", "locust"],         # umbrella; shielding eyes from dust; blanket under the moon; a locust on a frond
    ["weak", "drip", "flow", "soil"],                # a yellowing palm; a dripper; bucket and stopwatch; soil and trowel
    ["language", "bye", "unsure", "voice"],          # globe and speech bubbles; waving at sunset; shrug; voice note
    ["photo", "harvest", "expert", "thinking"],      # photographing a trunk; basket of dates; on the phone to an adviser; hourglass
]
SHEET3 = ROOT / "assets" / "stickers" / "jamal_sheet_3.png"
CELLS3 = [
    ["dashboard", "offline", "working", "allclear"],   # tablet with the farm; lantern and no signal; wheelbarrow; resting under a palm
    ["oops", "install", "boundary", "pollinate"],      # dropped bucket; phone with a plus; map and pencil; palm flower strand
    ["valve", "sent", "animals", "reminder"],          # turning a valve; high five and paper plane; water for a goat; calendar tick
    ["welldone", "night", "private", "help"],          # confetti; asleep under the moon; padlock; lifebuoy
]
APP = ROOT / "src" / "advisor" / "owner" / "static" / "stickers"   # the owner app's own copies (its empty and error states), smaller
APP_STICKERS = {"offline", "oops", "allclear", "reminder"}
THANKS_LANGS = ["ar", "bn", "en", "fil", "hi", "ml", "ne", "ps", "ta", "te", "ur"]   # one thank-you for every language the bot speaks
SIZE, PAD = 512, 16
ERODE = 12


def split(img: np.ndarray) -> list[np.ndarray]:
    """One mask per sticker. Neighbours on the sheet touch, and some overlap, so: shrink every shape, take each grid cell's
    biggest piece (in its middle) as that sticker's core, then flood outwards from every core at once over the solid shapes
    (a watershed): two stickers that overlap part along the narrowest join between them. Only the sticker's own solid shape is kept, holes filled; the faint speckle round it goes."""
    solid = img[..., 3] > 200
    core = ndimage.binary_erosion(solid, iterations=ERODE)
    seeds = np.zeros(solid.shape, np.int32)
    w = img.shape[1] / 4
    for r, (y0, y1) in enumerate(ROWS):
        for c in range(4):
            x0, x1 = round(c * w), round((c + 1) * w)
            part = np.zeros_like(core); part[y0 + 40:y1 - 40, x0 + 40:x1 - 40] = core[y0 + 40:y1 - 40, x0 + 40:x1 - 40]   # the cell's middle
            lab, n = ndimage.label(part)
            if not n:
                raise SystemExit(f"empty cell {r},{c}")
            seeds[lab == (np.argmax(ndimage.sum(part, lab, range(1, n + 1))) + 1)] = r * 4 + c + 1
    owner = watershed(-ndimage.distance_transform_edt(solid), seeds, mask=solid)   # floods from each core; overlaps part at their narrowest
    masks = []
    for k in range(1, 13):
        m = solid & (owner == k)
        lab, n = ndimage.label(m)
        m = lab == (np.argmax(ndimage.sum(m, lab, range(1, n + 1))) + 1)
        masks.append(ndimage.binary_dilation(ndimage.binary_fill_holes(m), iterations=1) & (owner == k))   # the outline's soft edge
    return masks


def split_flat(img: np.ndarray, rows: int, cols: int) -> list[np.ndarray]:
    """One mask per sticker on a sheet with a flat background colour and a gap round every sticker: anything clearly unlike the
    background is solid; each grid cell's solid pieces (all but specks) are its sticker, holes filled (so dark parts inside the white outline stay)."""
    rgb = img[..., :3].astype(np.int16)
    bg = np.median(np.concatenate([rgb[:6].reshape(-1, 3), rgb[-6:].reshape(-1, 3), rgb[:, :6].reshape(-1, 3), rgb[:, -6:].reshape(-1, 3)]), axis=0)
    solid = np.abs(rgb - bg).max(axis=2) > 28
    solid = ndimage.binary_opening(solid, iterations=1)
    h, w = solid.shape
    masks = []
    for r in range(rows):
        for c in range(cols):
            y0, y1, x0, x1 = round(r * h / rows), round((r + 1) * h / rows), round(c * w / cols), round((c + 1) * w / cols)
            part = np.zeros_like(solid); part[y0:y1, x0:x1] = solid[y0:y1, x0:x1]
            lab, n = ndimage.label(part)
            if not n:
                raise SystemExit(f"empty cell {r},{c}")
            sizes = ndimage.sum(part, lab, range(1, n + 1))          # the sticker, plus any piece of it that stands apart (a speech bubble, a raindrop)
            big = sizes.max()
            edge = set(np.unique(np.concatenate([lab[y0, x0:x1], lab[y1 - 1, x0:x1], lab[y0:y1, x0], lab[y0:y1, x1 - 1]]))) - {0}   # a sliver of a neighbour pokes in at the cell's edge
            keep = [k + 1 for k, z in enumerate(sizes) if z == big or (z >= max(250, big * 0.002) and (k + 1 not in edge or z > big * 0.2))]
            m = ndimage.binary_fill_holes(np.isin(lab, keep))
            masks.append(m)
    return masks


def fit(img: np.ndarray, mask: np.ndarray) -> Image.Image:
    rgba = img.copy()
    rgba[..., 3] = np.where(mask, rgba[..., 3], 0)
    ys, xs = np.nonzero(rgba[..., 3])
    crop = Image.fromarray(rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1], "RGBA")
    k = (SIZE - 2 * PAD) / max(crop.size)
    crop = crop.resize((round(crop.width * k), round(crop.height * k)), Image.LANCZOS)
    out = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    out.paste(crop, ((SIZE - crop.width) // 2, (SIZE - crop.height) // 2), crop)
    return out


def save(im: Image.Image, name: str) -> None:
    for q in (90, 82, 74, 66):
        path = OUT / f"{name}.webp"
        im.save(path, "WEBP", quality=q, method=6)
        if path.stat().st_size < 100_000:
            return
    raise SystemExit(f"{name}: over 100 KB")


def main() -> None:
    img = np.array(Image.open(SHEET).convert("RGBA"))
    masks = split(img)
    for i, name in enumerate(n for row in CELLS for n in row):
        im = fit(img, masks[i])
        for n in ([f"thanks_{l}" for l in THANKS_LANGS] if name == "thanks" else [name]):
            save(im, n)
        print(name)
    APP.mkdir(exist_ok=True)
    for sheet, cells in ((SHEET2, CELLS2), (SHEET3, CELLS3)):
        img = np.array(Image.open(sheet).convert("RGBA"))
        for name, m in zip((n for row in cells for n in row), split_flat(img, len(cells), len(cells[0]))):
            im = fit(img, m)
            save(im, name)
            if name in APP_STICKERS:
                im.resize((256, 256), Image.LANCZOS).save(APP / f"{name}.webp", "WEBP", quality=82, method=6)
            print(name)


if __name__ == "__main__":
    main()
