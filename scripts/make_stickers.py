"""Draw the bot's two animated WhatsApp stickers (decoration only, no data in them).

  welcome.webp  a date palm swaying in the sun, sent once after the language is picked
  water.webp    a water drop falling into ripples, sent with each week's advice
  meter.webp    how to take a reading, in four numbered steps with no words (so it works in every language):
                1 take the salt meter, 2 dip it in a bucket of the irrigation water, 3 read the number on its
                screen, 4 type that number in the chat and send it. Sent when the bot asks for the reading.

The mascot, a round baby date palm with a face (no words, so every sticker works in every language):
  hello.webp    waves hello: sent when a farmer greets the bot ("hi", "salam", "नमस्ते")
  check.webp    holds the meter up and tilts its head at a "?" bubble: sent with "You sent 5.2. Is that right?"
  happy.webp    bounces with sparkles: advice is "no change" (water and palms steady)
  wash.webp     a little cloud rains on it and the salt grains slide off into the sand: advice is "water longer"
  careful.webp  worried face, a phone and a red "!": advice is "call an adviser" or "fix drainage first"
  thanks_<lang>.webp  eyes closed, a heart beats above it, "thank you" written in the farmer's language
                (one per bot language): sent after the farmer says thanks and after feedback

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


# ---------- the mascot ----------
BODY, BODY_D = (205, 150, 92, 255), (170, 116, 64, 255)
INK, BLUSH, WHITE = (52, 34, 26, 255), (246, 150, 140, 255), (255, 255, 255, 255)
HEART, SPARK, SALT = (236, 72, 96, 255), (255, 214, 90, 255), (250, 250, 246, 255)
CLOUD, CLOUD_D = (236, 244, 250, 255), (196, 214, 228, 255)


def _sparkle(d, x, y, r, col=SPARK):
    d.polygon([(x, y - r), (x + r * 0.28, y - r * 0.28), (x + r, y), (x + r * 0.28, y + r * 0.28),
               (x, y + r), (x - r * 0.28, y + r * 0.28), (x - r, y), (x - r * 0.28, y - r * 0.28)], fill=col)


def _heart(d, x, y, r, col=HEART):
    d.ellipse([x - r, y - r * 0.8, x, y + r * 0.2], fill=col)
    d.ellipse([x, y - r * 0.8, x + r, y + r * 0.2], fill=col)
    d.polygon([(x - r * 0.98, y - r * 0.15), (x + r * 0.98, y - r * 0.15), (x, y + r * 1.05)], fill=col)


def _arm(d, x0, y0, ang, length=120):
    x1, y1 = x0 + math.cos(ang) * length, y0 + math.sin(ang) * length
    d.line([(x0, y0), (x1, y1)], fill=BODY_D, width=46)
    d.ellipse([x1 - 30, y1 - 30, x1 + 30, y1 + 30], fill=BODY)
    return x1, y1


def _buddy(d, cx, cy, ph, mood="smile", tilt=0.0, arm_l=None, arm_r=None, squash=0.0):
    """Round palm buddy. (cx, cy) = body centre. mood: smile | joy (^ ^) | worried | wink.
    arm_l / arm_r: angles in radians for raised arms (None = resting at the sides). Returns the hand points."""
    w, h = 210 * (1 + squash * 0.25), 230 * (1 - squash * 0.2)
    d.ellipse([cx - 300, cy + h - 40, cx + 300, cy + h + 110], fill=SAND)                     # sand mound
    hands = {}
    hands["l"] = _arm(d, cx - w + 20, cy + 40, arm_l if arm_l is not None else math.pi * 0.72, 110)
    hands["r"] = _arm(d, cx + w - 20, cy + 40, arm_r if arm_r is not None else math.pi * 0.28, 110)
    d.ellipse([cx - w, cy - h, cx + w, cy + h], fill=BODY, outline=BODY_D, width=10)
    for k in (-1, 0, 1):                                                                        # trunk rings
        y = cy + 70 + k * 58
        d.arc([cx - w * 0.8, y - 40, cx + w * 0.8, y + 40], 20, 160, fill=BODY_D, width=8)
    top = (cx + tilt * 60, cy - h - 6)
    # Date-palm fronds: long, spreading wide and arching down at the tips (not an upright tuft).
    for k, a in enumerate([-2.85, -2.42, -1.98, -1.57, -1.16, -0.72, -0.29]):
        wob = math.sin(ph + k * 0.9) * 0.07
        droop = 0.0 if abs(a + 1.57) < 0.1 else (-0.85 if a < -1.57 else 0.85)
        _frond(d, top[0], top[1], a + wob + tilt * 0.2, 270 if abs(a + 1.57) > 0.1 else 190, droop)
    for dx in (-26, 0, 26):                                                                     # a few dates
        d.ellipse([top[0] + dx - 15, top[1] + 4, top[0] + dx + 15, top[1] + 40], fill=(150, 70, 34, 255))
    ex, ey, sp = cx + tilt * 30, cy - 40, 78                                                    # face
    blink = (ph % (2 * math.pi)) > 5.7
    for side in (-1, 1):
        x = ex + side * sp
        if mood == "joy" or (mood == "wink" and side == 1):
            d.arc([x - 34, ey - 30, x + 34, ey + 30], 200, 340, fill=INK, width=14)
        elif blink:
            d.line([(x - 30, ey), (x + 30, ey)], fill=INK, width=12)
        else:
            d.ellipse([x - 30, ey - 38, x + 30, ey + 38], fill=INK)
            d.ellipse([x - 14, ey - 28, x + 6, ey - 8], fill=WHITE)
        if mood == "worried":
            d.line([(x - 34 * side, ey - 74), (x + 30 * side, ey - 56)], fill=INK, width=12)
        d.ellipse([x + side * 34 - 34, ey + 46, x + side * 34 + 34, ey + 82], fill=BLUSH)
    if mood == "worried":
        d.ellipse([ex - 22, ey + 70, ex + 22, ey + 110], fill=INK)
    else:
        big = mood in ("joy", "wink")
        d.chord([ex - (46 if big else 38), ey + 40, ex + (46 if big else 38), ey + (120 if big else 100)], 0, 180,
                fill=(180, 60, 60, 255) if big else INK)
        if big:
            d.chord([ex - 22, ey + 88, ex + 22, ey + 116], 180, 360, fill=(250, 140, 150, 255))
    return hands


def _bubble(d, x, y, r, col=WHITE):
    d.ellipse([x - r, y - r * 0.8, x + r, y + r * 0.8], fill=col, outline=INK, width=8)
    d.polygon([(x - r * 0.4, y + r * 0.55), (x - r * 0.75, y + r * 1.15), (x - r * 0.05, y + r * 0.7)], fill=col)


def _mini_meter(d, x, y, ang=0.0):
    """A small salt meter held in a hand at (x, y)."""
    pts = lambda dx, dy: (x + dx * math.cos(ang) - dy * math.sin(ang), y + dx * math.sin(ang) + dy * math.cos(ang))  # noqa: E731
    d.polygon([pts(-34, -150), pts(34, -150), pts(34, 60), pts(-34, 60)], fill=METER, outline=METER_D)
    d.polygon([pts(-24, -134), pts(24, -134), pts(24, -84), pts(-24, -84)], fill=(250, 255, 200, 255))
    d.polygon([pts(-10, 60), pts(10, 60), pts(10, 120), pts(-10, 120)], fill=STEEL)


def hello():
    frames = []
    for f in range(FRAMES):
        ph = 2 * math.pi * f / FRAMES
        im = Image.new("RGBA", (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        wave = -1.1 + math.sin(ph * 2) * 0.45
        hands = _buddy(d, 512, 560 - abs(math.sin(ph)) * 24, ph, "smile", tilt=math.sin(ph) * 0.15, arm_r=wave)
        hx, hy = hands["r"]
        for k in range(3):                                                   # waving lines
            a = wave - 0.5 + k * 0.5
            d.arc([hx - 90, hy - 90, hx + 90, hy + 90], math.degrees(a) - 12, math.degrees(a) + 12, fill=INK, width=10)
        _sparkle(d, 200, 260, 34 + 10 * math.sin(ph * 2)); _sparkle(d, 860, 640, 24 + 8 * math.cos(ph * 2))
        frames.append(_shrink(im))
    return frames


def check():
    frames = []
    for f in range(FRAMES):
        ph = 2 * math.pi * f / FRAMES
        im = Image.new("RGBA", (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        tilt = math.sin(ph) * 0.35
        hands = _buddy(d, 470, 600, ph, "smile", tilt=tilt, arm_l=-2.1, squash=0.0)
        _mini_meter(d, hands["l"][0], hands["l"][1] - 20, -0.35)
        pop = 0.85 + 0.15 * math.sin(ph * 2)
        _bubble(d, 790, 230, 120 * pop)
        q = _font(int(150 * pop)); tw = d.textlength("?", font=q)
        d.text((790 - tw / 2, 230 - 90 * pop), "?", font=q, fill=(0, 168, 132, 255))
        for k in range(3):                                                    # thinking dots
            r = 14 + 6 * (math.sin(ph * 2 - k) > 0)
            d.ellipse([640 - k * 42 - r, 390 + k * 34 - r, 640 - k * 42 + r, 390 + k * 34 + r], fill=WHITE, outline=INK, width=5)
        frames.append(_shrink(im))
    return frames


def happy():
    frames = []
    for f in range(FRAMES):
        ph = 2 * math.pi * f / FRAMES
        im = Image.new("RGBA", (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        jump = abs(math.sin(ph)); squash = max(0.0, 0.35 - jump) * 1.6
        _buddy(d, 512, 600 - jump * 90, ph, "joy", arm_l=-2.4 - jump * 0.3, arm_r=-0.74 + jump * 0.3, squash=squash)
        for k, (x, y) in enumerate([(170, 300), (860, 260), (820, 600), (210, 640), (512, 120)]):
            r = 20 + 22 * max(0.0, math.sin(ph * 2 + k * 1.3))
            _sparkle(d, x, y, r)
        frames.append(_shrink(im))
    return frames


def wash():
    frames = []
    for f in range(FRAMES):
        ph = 2 * math.pi * f / FRAMES; t = f / FRAMES
        im = Image.new("RGBA", (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        _buddy(d, 512, 640, ph, "joy", tilt=math.sin(ph) * 0.08, arm_l=-2.5, arm_r=-0.64)
        for k in range(14):                                                    # salt grains washing off at the sides
            side = -1 if k % 2 else 1
            x = 512 + side * (225 + (k * 37) % 70); y = 560 + ((t + k * 0.13) % 1.0) * 300
            if y < 880:
                d.rectangle([x - 9, y - 9, x + 9, y + 9], fill=SALT, outline=(200, 200, 196, 255), width=3)
        for k in range(9):                                                     # rain drops
            x = 300 + k * 52; y = 230 + ((t * 2 + k * 0.37) % 1.0) * 260
            d.ellipse([x - 12, y - 6, x + 12, y + 26], fill=WATER); d.polygon([(x, y - 26), (x - 11, y + 4), (x + 11, y + 4)], fill=WATER)
        cy = 150 + math.sin(ph) * 10                                           # cloud
        for (dx, dy, r) in [(-150, 30, 90), (-60, -20, 120), (60, -10, 110), (150, 30, 90)]:
            d.ellipse([512 + dx - r, cy + dy - r, 512 + dx + r, cy + dy + r], fill=CLOUD, outline=CLOUD_D, width=6)
        d.rectangle([380, cy + 10, 650, cy + 110], fill=CLOUD)
        for side in (-1, 1):                                                   # the cloud is happy too
            d.arc([512 + side * 40 - 18, cy + 20, 512 + side * 40 + 18, cy + 56], 200, 340, fill=INK, width=8)
        frames.append(_shrink(im))
    return frames


def careful():
    frames = []
    for f in range(FRAMES):
        ph = 2 * math.pi * f / FRAMES
        im = Image.new("RGBA", (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        shake = math.sin(ph * 4) * 10
        hands = _buddy(d, 470 + shake * 0.4, 600, ph, "worried", arm_r=-0.9)
        hx, hy = hands["r"]                                                    # phone held up to call an adviser
        d.rounded_rectangle([hx - 44, hy - 150, hx + 44, hy + 20], radius=18, fill=(30, 30, 34, 255))
        d.rounded_rectangle([hx - 32, hy - 130, hx + 32, hy - 4], radius=8, fill=(0, 168, 132, 255))
        for k in range(2):                                                     # ringing
            r = 60 + k * 36 + 10 * math.sin(ph * 3)
            d.arc([hx - r, hy - 70 - r, hx + r, hy - 70 + r], -60, 30, fill=(0, 168, 132, 255), width=9)
        _bubble(d, 250 + shake, 220, 100, (255, 236, 230, 255))
        e = _font(150); tw = d.textlength("!", font=e)
        d.text((250 + shake - tw / 2, 130), "!", font=e, fill=(214, 48, 40, 255))
        frames.append(_shrink(im))
    return frames


TEXT_DIR = Path(__file__).with_name("sticker_text")


def thanks(lang: str = "en"):
    """The mascot hugs a beating heart, with "thank you" in the farmer's language on a bouncing banner.
    The words are pre-drawn by Chrome (scripts/sticker_text/thanks_<lang>.png) because Pillow here has no
    text shaping: Arabic, Urdu and Hindi letters would not join. If the wording changes, re-draw them with
    `node scripts/sticker_text/make_words.mjs scripts/sticker_text [lang ...]` (needs Playwright and Chrome)."""
    word = Image.open(TEXT_DIR / f"thanks_{lang}.png").convert("RGBA")
    word = word.crop(word.getbbox())
    k = min(820 / word.width, 260 / word.height)
    word = word.resize((int(word.width * k), int(word.height * k)), Image.LANCZOS)
    frames = []
    for f in range(FRAMES):
        ph = 2 * math.pi * f / FRAMES
        im = Image.new("RGBA", (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        _buddy(d, 512, 500, ph, "joy", tilt=math.sin(ph) * 0.12, arm_l=-0.6, arm_r=-2.55)   # hug pose
        beat = 1 + 0.18 * max(0.0, math.sin(ph * 2))
        _heart(d, 512, 110, 90 * beat)
        for k in range(3):
            y = 380 - ((f / FRAMES + k / 3) % 1.0) * 260; a = int(255 * (1 - (f / FRAMES + k / 3) % 1.0))
            _heart(d, 200 + k * 320, y, 34, (HEART[0], HEART[1], HEART[2], a))
        bob = int(math.sin(ph * 2) * 10)
        im.alpha_composite(word, (512 - word.width // 2, 1010 - word.height + bob))
        frames.append(_shrink(im))
    return frames


def save(frames: list[Image.Image], name: str, ms: int) -> Path:
    OUT.mkdir(parents=True, exist_ok=True)
    p = OUT / name
    for quality in (80, 70, 60, 50):      # WhatsApp refuses animated stickers over 500 KB
        frames[0].save(p, format="WEBP", save_all=True, append_images=frames[1:], duration=ms, loop=0, quality=quality, method=6)
        if p.stat().st_size < 490_000:
            break
    return p


if __name__ == "__main__":
    import sys
    makers = {"welcome": (welcome, 110), "water": (water, 90), "meter": (meter, 140), "hello": (hello, 90),
              "check": (check, 100), "happy": (happy, 80), "wash": (wash, 90), "careful": (careful, 90),
              **{f"thanks_{l}": ((lambda l=l: thanks(l)), 100) for l in ("en", "hi", "ar", "ur", "bn", "ml", "ps", "fil", "ta", "te", "ne")}}
    for name in (sys.argv[1:] or makers):
        fn, ms = makers[name]
        p = save(fn(), f"{name}.webp", ms)
        print(p.name, p.stat().st_size // 1024, "KB")
