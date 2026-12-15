"""Draw the bot's two animated WhatsApp stickers (decoration only, no data in them).

  welcome.webp  a date palm swaying in the sun, sent once after the language is picked
  water.webp    a water drop falling into ripples, sent with each week's advice

WhatsApp sticker rules (Cloud API media docs): WebP, 512x512, animated <= 500 KB.
Run:  .venv/bin/python scripts/make_stickers.py
"""
from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parents[1] / "src" / "advisor" / "bot" / "media"
S = 1024            # draw at 2x, shrink to 512 for smooth edges
FRAMES = 16
SAND, SAND_D = (233, 196, 140, 255), (214, 170, 110, 255)
TRUNK, TRUNK_D = (139, 94, 52, 255), (110, 72, 38, 255)
LEAF, LEAF_D = (74, 150, 72, 255), (46, 112, 52, 255)
SUN = (255, 196, 66, 255)
WATER, WATER_D = (64, 170, 220, 255), (28, 120, 180, 255)


def _shrink(im: Image.Image) -> Image.Image:
    return im.resize((512, 512), Image.LANCZOS)


def _frond(d: ImageDraw.ImageDraw, x, y, ang, length, droop):
    """One curved palm leaf as a filled polygon around a bent spine."""
    pts_l, pts_r = [], []
    for i in range(13):
        t = i / 12
        a = ang + droop * t * t
        px = x + math.cos(a) * length * t
        py = y + math.sin(a) * length * t
        w = 34 * math.sin(math.pi * min(t * 1.15, 1))
        nx, ny = -math.sin(a), math.cos(a)
        pts_l.append((px + nx * w, py + ny * w))
        pts_r.append((px - nx * w * 0.35, py - ny * w * 0.35))
    d.polygon(pts_l + pts_r[::-1], fill=LEAF)
    d.line([(x, y)] + [((l[0] + r[0]) / 2, (l[1] + r[1]) / 2) for l, r in zip(pts_l, pts_r)], fill=LEAF_D, width=6)


def welcome() -> list[Image.Image]:
    frames = []
    for f in range(FRAMES):
        ph = 2 * math.pi * f / FRAMES
        im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        # sun with slowly turning rays
        cx, cy, r = 760, 250, 110
        for k in range(12):
            a = ph / 3 + k * math.pi / 6
            d.line([(cx + math.cos(a) * (r + 30), cy + math.sin(a) * (r + 30)),
                    (cx + math.cos(a) * (r + 80), cy + math.sin(a) * (r + 80))], fill=SUN, width=18)
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=SUN)
        # dune
        d.ellipse([-200, 800, 1224, 1300], fill=SAND)
        d.ellipse([500, 860, 1300, 1200], fill=SAND_D)
        # trunk, gently leaning with the wind
        sway = math.sin(ph) * 22
        top = (470 + sway, 380)
        base = (440, 880)
        for i in range(10):
            t0, t1 = i / 10, (i + 1) / 10
            x0 = base[0] + (top[0] - base[0]) * t0
            y0 = base[1] + (top[1] - base[1]) * t0
            x1 = base[0] + (top[0] - base[0]) * t1
            y1 = base[1] + (top[1] - base[1]) * t1
            w = 46 - 14 * t0
            d.polygon([(x0 - w, y0), (x0 + w, y0), (x1 + w - 6, y1), (x1 - w + 6, y1)], fill=TRUNK if i % 2 else TRUNK_D)
        # fronds
        for k, base_ang in enumerate([-2.9, -2.3, -1.75, -1.25, -0.75, -0.2, 0.35]):
            wob = math.sin(ph + k * 0.7) * 0.08
            droop = 0.9 if base_ang < -1.6 else -0.9
            if -1.6 < base_ang < -1.4:
                droop = 0.3
            _frond(d, top[0], top[1], base_ang + wob, 330, droop * 0.6)
        # dates
        for dx in (-30, 0, 30):
            d.ellipse([top[0] + dx - 18, top[1] + 20, top[0] + dx + 18, top[1] + 62], fill=(170, 90, 40, 255))
        frames.append(_shrink(im))
    return frames


def water() -> list[Image.Image]:
    frames = []
    cx, ground = 512, 760
    for f in range(FRAMES):
        t = f / FRAMES
        im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        d.ellipse([140, ground - 70, 884, ground + 110], fill=SAND)
        if t < 0.5:   # drop falling
            y = 120 + (ground - 160) * (t / 0.5) ** 2
            d.ellipse([cx - 70, y - 40, cx + 70, y + 110], fill=WATER)
            d.polygon([(cx, y - 120), (cx - 66, y + 10), (cx + 66, y + 10)], fill=WATER)
            d.ellipse([cx - 30, y + 10, cx - 4, y + 50], fill=(220, 242, 255, 255))
        else:          # ripples spreading and fading
            k = (t - 0.5) / 0.5
            for j in range(3):
                rr = 60 + 300 * max(0.0, k - j * 0.18)
                if rr <= 60:
                    continue
                a = int(255 * max(0.0, 1 - k))
                d.ellipse([cx - rr, ground - rr * 0.28, cx + rr, ground + rr * 0.28],
                          outline=(WATER_D[0], WATER_D[1], WATER_D[2], a), width=14)
            sp = 1 - abs(2 * k - 1)
            for sx in (-1, 1):
                d.ellipse([cx + sx * 90 * k - 16, ground - 120 * sp - 16, cx + sx * 90 * k + 16, ground - 120 * sp + 16],
                          fill=WATER)
        frames.append(_shrink(im))
    return frames


def save(frames: list[Image.Image], name: str, ms: int) -> Path:
    OUT.mkdir(parents=True, exist_ok=True)
    p = OUT / name
    frames[0].save(p, format="WEBP", save_all=True, append_images=frames[1:], duration=ms, loop=0, quality=80, method=6)
    return p


if __name__ == "__main__":
    for p in (save(welcome(), "welcome.webp", 110), save(water(), "water.webp", 90)):
        print(p.name, p.stat().st_size // 1024, "KB")
