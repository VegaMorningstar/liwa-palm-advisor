"""Weave the carpet frame around the film on the Use page: python scripts/carpet_frame.py
Red, black and white bands after Al Sadu, the Bedouin weaving of the Emirates. Drawn knot by knot, then given wool texture, uneven
dye and a fringe. The opening is 16:9, so the frame grows and shrinks with the film. Needs numpy, scipy and Pillow (not the build).
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter

OUT = Path(__file__).resolve().parents[1] / "site/assets/start/carpet.webp"
K, W, H, B, F = 4, 320, 180, 30, 14      # pixels per knot; opening, border and fringe in knots
RED, BLACK, WHITE, DARK = 0, 1, 2, 3
DYE = np.array([[150, 27, 31], [31, 24, 22], [233, 221, 197], [104, 17, 24]], float)
rng = np.random.default_rng(7)


def side(d: int, s: int) -> int:
    """The thread at depth d from the outer edge and place s along the side (the pattern repeats every 20 knots)."""
    if d < 2 or d in (10, 21) or d > 27:
        return BLACK
    if d < 4 or d in (26, 27):
        return RED
    if d < 10 or d in (22, 23, 24, 25):           # rows of small triangles
        k, size = (d - 4, 5) if d < 10 else (25 - d, 4)
        u = abs(s % 10 - 4.5)
        return (WHITE if d < 10 else BLACK) if u < size - k * .85 + .3 else (BLACK if d < 10 else WHITE)
    u, v = abs(s % 20 - 9.5), abs(d - 15.5)         # stepped diamonds on red
    r = np.floor(u / 1.5) * 1.5 + v
    if r < 1.8:
        return WHITE
    if r < 3.8:
        return RED
    if r < 5.8:
        return BLACK
    if r < 7.4:
        return WHITE
    return BLACK if u > 8.4 and v < 3.5 and int(v) % 2 == 0 else (DARK if r > 10.5 else RED)


def corner(a: int, b: int) -> int:
    """A square with an eight-pointed star where two sides meet."""
    e = min(a, b, B - 1 - a, B - 1 - b)
    if e < 2 or e == 4:
        return BLACK
    if e < 4:
        return RED
    x, y = abs(a - 14.5), abs(b - 14.5)
    r = min(max(x, y) * 1.32, (x + y) * .94)
    return WHITE if r < 2 else RED if r < 4.5 else BLACK if r < 7 else WHITE if r < 10.2 else BLACK if r < 11.6 else DARK


def weave() -> Image.Image:
    h, w = H + 2 * B, W + 2 * B
    knots = np.zeros((h, w), int)
    for y in range(h):
        for x in range(w):
            dy, dx = min(y, h - 1 - y), min(x, w - 1 - x)
            if dy < B and dx < B:
                knots[y, x] = corner(dy, dx)
            elif dy < B:
                knots[y, x] = side(dy, x - B)
            elif dx < B:
                knots[y, x] = side(dx, y - B)
    rgb = DYE[knots]
    rgb *= (1 + rng.normal(0, .075, (h, w)))[..., None]                                    # every knot a little different
    rgb *= (1 + .055 * np.repeat(gaussian_filter(rng.normal(0, 1, (h, 1)), (5, 0)) * 4, w, 1))[..., None]   # dye changes between batches of wool
    worn = np.clip(gaussian_filter(rng.normal(0, 1, (h, w)), 13) * 13, -1, 1)[..., None]
    rgb = rgb * (1 + .07 * worn) + np.clip(worn, 0, 1) * 7
    big = rgb.repeat(K, 0).repeat(K, 1)
    yy, xx = np.mgrid[0:h * K, 0:w * K]
    slant = np.where((xx // K) % 2 == 0, 1, -1) * (xx % K - 1.5) * .55                       # two leaning strands make each knot a small v
    strand = np.cos((yy + slant) % K / K * 2 * np.pi - np.pi)
    big *= (.91 + .13 * strand - .09 * (xx % K == 0))[..., None]
    big *= (1 + gaussian_filter(rng.normal(0, 1, big.shape[:2]), (.5, 1.1)) * .09)[..., None]   # loose wool
    edge = np.minimum(np.minimum(yy, h * K - 1 - yy), np.minimum(xx, w * K - 1 - xx))
    big *= (.8 + .2 * np.clip(edge / 9, 0, 1))[..., None]                                   # the edge rolls over
    ix, iy = np.maximum(B * K - xx, xx - (w - B) * K), np.maximum(B * K - yy, yy - (h - B) * K)
    big *= (.72 + .28 * np.clip(np.maximum(ix, iy) / 12, 0, 1))[..., None]                      # shade where it meets the film
    return Image.fromarray(np.clip(big, 0, 255).astype("uint8"))


def main() -> None:
    body = weave()
    out = Image.new("RGBA", (body.width + 2 * F * K, body.height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(out)
    for left in (True, False):                                                            # the fringe, tied in small bunches
        x0, step = (F * K + 3, -1) if left else (F * K + body.width - 3, 1)
        for y in range(5, body.height - 4, 11):
            tip = y + rng.normal(0, 4)
            for _ in range(9):
                a, end, n = rng.uniform(-4.5, 4.5), tip + rng.normal(0, 4.5), F * K * rng.uniform(.7, .97)
                shade = rng.uniform(.74, 1.03)
                pts = [(x0 + step * n * t, y + a * (1 - min(t * 3.2, 1) * .75) + (end - y) * t ** 2 + np.sin(t * 5 + a) * 1.1) for t in np.linspace(0, 1, 14)]
                draw.line(pts, fill=tuple(int(c * shade) for c in (228, 214, 186)) + (255,), width=2, joint="curve")
            kx = x0 + step * 17
            draw.ellipse((kx - 4, y - 3.5, kx + 4, y + 3.5), fill=(196, 180, 150, 255))
    out.paste(body, (F * K, 0))
    hole = Image.new("RGBA", (W * K, H * K), (24, 18, 16, 255))
    out.paste(hole, ((F + B) * K, B * K))
    out.save(OUT, quality=72, method=6, alpha_quality=85)
    print(OUT.name, out.size, f"{OUT.stat().st_size / 1024:.0f} KB; inset left/right {100 * (F + B) * K / out.width:.3f}%, top/bottom {100 * B * K / out.height:.3f}%")


if __name__ == "__main__":
    main()
