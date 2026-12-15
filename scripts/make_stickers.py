"""Draw the bot's two animated WhatsApp stickers (decoration only, no data in them).

  welcome.webp  a date palm swaying in the sun, sent once after the language is picked
  water.webp    a water drop falling into ripples, sent with each week's advice
  meter.webp    how to take a reading, in four numbered steps with no words (so it works in every language):
                1 take the salt meter, 2 dip it in a bucket of the irrigation water, 3 read the number on its
                screen, 4 type that number in the chat and send it. Sent when the bot asks for the reading.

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


METER, METER_D = (34, 86, 96, 255), (22, 60, 68, 255)
SCREEN, LCD = (196, 226, 190, 255), (30, 48, 36, 255)
STEEL = (176, 184, 190, 255)
BUCKET, BUCKET_D = (226, 108, 62, 255), (184, 80, 44, 255)
CHAT_BG, BUBBLE = (236, 229, 221, 255), (220, 248, 198, 255)
BADGE = (142, 42, 30, 255)


def _font(size: int):
    from PIL import ImageFont
    for f in ("/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            continue
    return ImageFont.load_default(size=size)


def _meter(d: ImageDraw.ImageDraw, x, y, reading: str | None, glow: bool = False):
    """A pen-style salt (EC) meter: screen near the top, body, steel probe at the bottom. (x, y) = top centre."""
    w, h = 150, 470
    d.rounded_rectangle([x - w / 2, y, x + w / 2, y + h], radius=50, fill=METER, outline=METER_D, width=8)
    d.rounded_rectangle([x - 52, y + 50, x + 52, y + 160], radius=14, fill=(250, 255, 200, 255) if glow else SCREEN, outline=METER_D, width=6)
    if reading:
        f = _font(64)
        tw = d.textlength(reading, font=f)
        d.text((x - tw / 2, y + 70), reading, font=f, fill=LCD)
    d.ellipse([x - 22, y + 200, x + 22, y + 244], fill=(90, 150, 160, 255))      # the button
    d.rectangle([x - 22, y + h - 6, x + 22, y + h + 120], fill=STEEL)              # probe
    d.ellipse([x - 22, y + h + 100, x + 22, y + h + 140], fill=STEEL)


def _bucket(d: ImageDraw.ImageDraw, splash: float = 0.0, front: bool = False):
    """The bucket of irrigation water. Drawn in two parts so the probe can go 'into' the water."""
    top, bot = 700, 960
    if not front:
        d.arc([300, top - 300, 724, top + 120], 200, 340, fill=(120, 120, 120, 255), width=10)   # handle, behind the meter
        d.ellipse([250, top - 50, 774, top + 50], fill=BUCKET_D)
        d.ellipse([272, top - 36, 752, top + 36], fill=WATER)
        if splash > 0:   # ripples on the water where the probe went in
            for j in range(2):
                rr = 40 + 170 * max(0.0, splash - j * 0.3)
                a = int(255 * max(0.0, 1 - splash))
                d.ellipse([512 - rr, top - rr * 0.18, 512 + rr, top + rr * 0.18], outline=(255, 255, 255, a), width=8)
    else:
        d.polygon([(250, top), (774, top), (720, bot), (304, bot)], fill=BUCKET)
        d.ellipse([304, bot - 30, 720, bot + 30], fill=BUCKET_D)
        d.line([(250, top), (774, top)], fill=BUCKET_D, width=10)


def _phone(d: ImageDraw.ImageDraw, x, y, bubble_up: float, send_pulse: float):
    w, h = 420, 640
    d.rounded_rectangle([x, y, x + w, y + h], radius=56, fill=(30, 30, 34, 255))
    d.rounded_rectangle([x + 22, y + 60, x + w - 22, y + h - 60], radius=20, fill=CHAT_BG)
    f = _font(88)
    by = y + h - 210 - 120 * bubble_up
    if bubble_up > 0:
        d.rounded_rectangle([x + 150, by, x + w - 46, by + 120], radius=28, fill=BUBBLE)
        d.text((x + 182, by + 14), "5.2", font=f, fill=(20, 20, 20, 255))
    # the typing row with the send button
    d.rounded_rectangle([x + 40, y + h - 160, x + w - 140, y + h - 82], radius=36, fill=(255, 255, 255, 255))
    if bubble_up == 0:
        d.text((x + 66, y + h - 158), "5.2", font=_font(64), fill=(20, 20, 20, 255))
    r = 46 + 10 * send_pulse
    cx, cy = x + w - 86, y + h - 121
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(0, 168, 132, 255))
    d.polygon([(cx - 22, cy - 22), (cx + 26, cy), (cx - 22, cy + 22), (cx - 12, cy)], fill=(255, 255, 255, 255))


def _badge(d: ImageDraw.ImageDraw, n: int):
    """Step number top-left, and four dots showing where in the sequence we are."""
    d.ellipse([40, 40, 200, 200], fill=BADGE)
    f = _font(104)
    tw = d.textlength(str(n), font=f)
    d.text((120 - tw / 2, 56), str(n), font=f, fill=(255, 255, 255, 255))
    for k in range(4):
        cx = 260 + k * 56
        d.ellipse([cx - 16, 104, cx + 16, 136], fill=BADGE if k < n else (220, 200, 170, 255))


def meter() -> list[Image.Image]:
    frames = []
    n = 48
    ease = lambda t: 0.5 - 0.5 * math.cos(math.pi * max(0.0, min(1.0, t)))   # noqa: E731
    for f in range(n):
        im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        if f < 10:                      # 1: the meter comes into the hand, above the bucket
            t = ease(f / 9)
            _bucket(d); _meter(d, 512, -420 + 520 * t, None); _bucket(d, front=True); _badge(d, 1)
        elif f < 22:                    # 2: dip the probe into the water
            t = ease((f - 10) / 6)
            y = 100 + 200 * t
            _bucket(d, splash=max(0.0, (f - 15) / 6)); _meter(d, 512, y, None); _bucket(d, front=True); _badge(d, 2)
        elif f < 34:                    # 3: lift it and read the screen; the number appears and blinks
            t = ease((f - 22) / 5)
            y = 300 - 160 * t
            shown = "5.2" if f >= 25 and (f < 30 or f % 2 == 0) else ("..." if f >= 23 else None)
            _bucket(d); _meter(d, 512, y, shown, glow=f >= 25); _bucket(d, front=True); _badge(d, 3)
        else:                           # 4: type that number in the chat and send it
            t = ease((f - 34) / 4)
            _meter(d, 512 - 290 * t, 140 + 60 * t, "5.2")
            up = ease((f - 41) / 4)
            _phone(d, 1024 - 460 * t, 300, up, 1.0 if 39 <= f <= 41 else 0.0)
            _badge(d, 4)
        frames.append(_shrink(im))
    return frames


def save(frames: list[Image.Image], name: str, ms: int) -> Path:
    OUT.mkdir(parents=True, exist_ok=True)
    p = OUT / name
    frames[0].save(p, format="WEBP", save_all=True, append_images=frames[1:], duration=ms, loop=0, quality=80, method=6)
    return p


if __name__ == "__main__":
    for p in (save(welcome(), "welcome.webp", 110), save(water(), "water.webp", 90), save(meter(), "meter.webp", 140)):
        print(p.name, p.stat().st_size // 1024, "KB")
