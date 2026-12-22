"""Pictures for the home page's "problem in numbers": each one shows its number as a thing you can count.

  0  ~97 % of groundwater saline   an aquifer cut open: a thin lens of fresh water (3 % of the area) floats on salt water,
                                   the way Liwa's fresh water sits on brine; a farm well reaches down into the lens
  1  ~20x used vs. refilled        twenty drops taken for every one drop nature puts back
  2  ~60 % of soil samples         ten soil cores from the lab; six are white with salt
  3  >80 % of irrigated land       ten farm plots seen from above; eight show salt crust and yellowing palms

Fixed seed, the same on every build. Writes scripts/site/parts/pn_art_<n>.html, used by pages/home.html.

    python scripts/site/numbers_art.py
"""
from __future__ import annotations

import math
import random
from pathlib import Path

PARTS = Path(__file__).parent / "parts"


def f(v: float) -> str:
    return f"{v:.1f}".rstrip("0").rstrip(".")


def drop(x: float, y: float, s: float) -> str:
    """A water drop, tip up, centred on (x, y), s high."""
    r = s * 0.36
    return f"M{f(x)} {f(y - s / 2)}C{f(x + r * .55)} {f(y - s * .2)} {f(x + r)} {f(y + s * .05)} {f(x + r)} {f(y + s * .2)}A{f(r)} {f(r)} 0 0 1 {f(x - r)} {f(y + s * .2)}C{f(x - r)} {f(y + s * .05)} {f(x - r * .55)} {f(y - s * .2)} {f(x)} {f(y - s / 2)}Z"


def lens() -> str:
    rng = random.Random(2)
    w, h, top = 300, 150, 52
    area = w * (h - top)
    b = 0.03 * area / (math.pi * 46)            # a lens 92 wide whose area is 3 % of the aquifer
    specks = "".join(f'<circle cx="{f(rng.uniform(3, w - 3))}" cy="{f(rng.uniform(top + 4 + 2 * b, h - 3))}" r="{f(rng.uniform(.6, 1.3))}"/>' for _ in range(120))
    dunes = "M0 30C40 20 80 22 120 27S210 20 300 26V52H0Z"
    palm = ('<g class="pa-palm"><path d="M196 27V8" class="pa-tr"/><path d="M196 8c-7-4-15-3-21 2M196 8c7-4 15-3 21 2M196 8c-4-6-11-8-17-7M196 8c4-6 11-8 17-7M196 8c-1-6 0-9 2-11"/></g>')
    return (f'<svg viewBox="0 -18 {w} {h + 18}" class="pa pa-0" preserveAspectRatio="xMidYMid slice" focusable="false">'
            f'<rect class="pa-sky" y="-18" width="{w}" height="58"/><path class="pa-sand" d="{dunes}"/>'
            f'<rect class="pa-soil" y="40" width="{w}" height="{top - 40}"/>'
            f'<rect class="pa-brine" y="{top}" width="{w}" height="{h - top}"/><g class="pa-specks">{specks}</g>'
            f'<ellipse class="pa-lens" cx="150" cy="{f(top + b + 1)}" rx="46" ry="{f(b)}"/>'
            f'<path class="pa-well" d="M196 27V{f(top + b * .9)}"/>{palm}</svg>')


def drops() -> tuple[str, str]:
    used = "".join(f'<path d="{drop(7 + i * 14.4, 11, 18)}"/>' for i in range(20))
    back = f'<path d="{drop(7, 11, 18)}"/>'
    row = lambda body, cls: f'<svg viewBox="0 0 290 22" class="pa-row {cls}" preserveAspectRatio="xMinYMid meet" focusable="false">{body}</svg>'
    return row(used, "pa-used"), row(back, "pa-back")


def cores() -> str:
    rng = random.Random(4)
    out = []
    for i in range(10):
        x = 8 + i * 29
        salty = i in (0, 1, 3, 4, 6, 8)          # six of ten, mixed along the rack
        layers = []
        y = 26
        for k, (hgt, col) in enumerate(((22, "#C8925A"), (30, "#A86E3E"), (34, "#8A5732"), (30, "#6F4428"))):
            layers.append(f'<rect x="{x}" y="{y}" width="22" height="{hgt}" fill="{col}"/>')
            y += hgt
        salt = ""
        if salty:
            salt = f'<rect class="pa-crust" x="{x}" y="26" width="22" height="{rng.uniform(9, 14):.1f}"/>'
            salt += "".join(f'<circle class="pa-xtal" cx="{f(x + rng.uniform(2, 20))}" cy="{f(rng.uniform(38, 95))}" r="{f(rng.uniform(.7, 1.6))}"/>' for _ in range(16))
        out.append(f'<g class="pa-core"><clipPath id="pc{i}"><rect x="{x}" y="26" width="22" height="116" rx="4"/></clipPath>'
                   f'<g clip-path="url(#pc{i})">{"".join(layers)}{salt}</g>'
                   f'<rect class="pa-glass" x="{x}" y="26" width="22" height="116" rx="4"/>'
                   f'<rect class="pa-cap {"pa-cap-s" if salty else ""}" x="{x - 2}" y="16" width="26" height="10" rx="3"/></g>')
    return f'<svg viewBox="0 -22 300 194" class="pa pa-2" preserveAspectRatio="xMidYMid slice" focusable="false"><rect class="pa-lab" y="-22" width="300" height="194"/><rect class="pa-bench" y="142" width="300" height="30"/>{"".join(out)}</svg>'


def crown(x: float, y: float, rng, sick: bool) -> str:
    """A palm seen from above: a shadow, then pointed fronds round the heart."""
    n = 8 if not sick else 6
    leaves = []
    for k in range(n):
        a = k / n * 2 * math.pi + rng.uniform(-.25, .25)
        L = rng.uniform(5.2, 6.6) * (.8 if sick else 1)
        ex, ey = x + math.cos(a) * L, y + math.sin(a) * L
        nx, ny = -math.sin(a) * 1.5, math.cos(a) * 1.5
        mx, my = x + math.cos(a) * L * .5, y + math.sin(a) * L * .5
        leaves.append(f"M{f(x)} {f(y)}Q{f(mx + nx)} {f(my + ny)} {f(ex)} {f(ey)}Q{f(mx - nx)} {f(my - ny)} {f(x)} {f(y)}Z")
    return (f'<ellipse class="pa-shadow" cx="{f(x + 2)}" cy="{f(y + 2.2)}" rx="5.6" ry="4.8"/>'
            f'<path class="{"pa-tree-sick" if sick else "pa-tree"}" d="{"".join(leaves)}"/>')


def plots() -> str:
    rng = random.Random(6)
    out = ['<rect class="pa-desert" y="-22" width="300" height="194"/>']
    hurt = {0, 1, 2, 4, 5, 6, 8, 9}               # eight of ten
    for i in range(10):
        c, r = i % 5, i // 5
        x, y = 8 + c * 58, 10 + r * 70
        bad = i in hurt
        out.append(f'<rect class="pa-plot {"pa-plot-bad" if bad else ""}" x="{x}" y="{y}" width="52" height="62" rx="5"/>')
        if bad:
            for _ in range(3):
                cx, cy = x + rng.uniform(10, 42), y + rng.uniform(10, 52)
                pts = []
                for k in range(9):
                    a = k / 9 * 2 * math.pi
                    rr = rng.uniform(5, 11)
                    pts.append(f"{f(cx + math.cos(a) * rr)} {f(cy + math.sin(a) * rr * .8)}")
                out.append(f'<path class="pa-saltp" d="M{"L".join(pts)}Z"/>')
        for py in range(4):
            for px in range(3):
                tx, ty = x + 10 + px * 16, y + 9 + py * 15
                sick = bad and rng.random() > 0.35
                out.append(crown(tx, ty, rng, sick))
    return f'<svg viewBox="0 -22 300 194" class="pa pa-3" preserveAspectRatio="xMidYMid slice" focusable="false">{"".join(out)}</svg>'


def main() -> None:
    used, back = drops()
    files = {
        0: lens(),
        1: f'<i>{{{{hm.used}}}}</i>{used}<i>{{{{hm.back}}}}</i>{back}',
        2: cores(),
        3: plots(),
    }
    for n, body in files.items():
        (PARTS / f"pn_art_{n}.html").write_text(body + "\n", encoding="utf-8")
    print("wrote", ", ".join(f"pn_art_{n}.html" for n in files))


if __name__ == "__main__":
    main()
