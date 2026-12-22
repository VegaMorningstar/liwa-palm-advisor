"""The home page's first picture: two date palms in a cut through the ground, one healthy, one with salt in its roots.

Drawn from numbers (fronds, leaflets, roots, salt crystals) with a fixed seed, so it looks grown rather than drawn and is
the same on every build. Writes scripts/site/parts/hero_cut.html, used by pages/home.html as {{> hero_cut}}.

    python scripts/site/hero_cut.py
"""
from __future__ import annotations

import math
import random
from pathlib import Path

OUT = Path(__file__).parent / "parts" / "hero_cut.html"
W, H, GROUND, WATER = 600, 430, 244, 392
R = random.Random(7)


def f(v: float) -> str:
    return f"{v:.1f}".rstrip("0").rstrip(".")


def pts(*xy) -> str:
    return " ".join(f(v) for v in xy)


def surface(x: float) -> float:
    return GROUND + 3.2 * math.sin(x / 61) + 2.1 * math.sin(x / 23 + 1.3)


# ------------------------------------------------------------------ palms
def mix(a: str, b: str, t: float) -> str:
    t = max(0.0, min(1.0, t))
    ca = [int(a[i:i + 2], 16) for i in (1, 3, 5)]
    cb = [int(b[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x + (y - x) * t):02X}" for x, y in zip(ca, cb))


def blade(px, py, lx, ly, ln, w, sag, part=(0.0, 1.0)):
    """One stiff, tapered date-palm leaflet from (px, py) along (lx, ly), bending a little under its own weight.
    part=(a, b) draws only that stretch of it (used for the salt-burnt tips)."""
    nx, ny = -ly, lx

    def at(t):
        return px + lx * ln * t, py + ly * ln * t + sag * t * t

    a, b = part
    x0, y0 = at(a)
    x1, y1 = at(b)
    xm, ym = at((a + b) / 2)
    w0 = w * (1 - a) * 0.5
    wm = w * (1 - (a + b) / 2) * 0.55
    sx, sy = x0 + nx * w0, y0 + ny * w0               # relative commands keep the file small (thousands of leaflets)
    r = lambda v: f"{v:.1f}".rstrip("0").rstrip(".").replace("-0.", "-.").lstrip("0") or "0"
    q = lambda *v: " ".join(r(c) for c in v).replace(" -", "-")
    return (f"M{q(sx, sy)}q{q(xm + nx * wm - sx, ym + ny * wm - sy, x1 - sx, y1 - sy)}"
            f"q{q(xm - nx * wm - x1, ym - ny * wm - y1, x0 - nx * w0 - x1, y0 - ny * w0 - y1)}z")


def frond(hx, hy, elev, azim, length, rng, sick=False, dead=False):
    """One pinnate frond seen in perspective. elev is its angle above level (young fronds stand up, old ones droop),
    azim its direction round the trunk (z > 0 faces the viewer). Returns depth, midrib, leaflets, burnt tips."""
    dx, dy, z = math.cos(elev) * math.cos(azim), -math.sin(elev), math.cos(elev) * math.sin(azim)
    pr = max(math.hypot(dx, dy), 0.32)
    ux, uy = dx / math.hypot(dx, dy) if (dx or dy) else 0, dy / math.hypot(dx, dy) if (dx or dy) else -1
    lp = length * pr
    fall = length * (0.05 + 0.34 * math.cos(elev) ** 2) * (1.6 if sick else 1) * (0.5 if dead else 1)
    kx, ky = hx + ux * lp * 0.55, hy + uy * lp * 0.55 - length * 0.06 * (0 if dead else 1)
    tx, ty = hx + ux * lp, hy + uy * lp + fall
    rib = f"M{pts(hx, hy)}Q{pts(kx, ky)} {pts(tx, ty)}"
    leaf = (17 if not sick else 13) * (0.6 if dead else 1) * (0.75 + 0.25 * pr)
    n = 19 if not sick else 16
    blades, tips = [], []
    for i in range(n):
        t = 0.08 + 0.9 * i / (n - 1)
        x = (1 - t) ** 2 * hx + 2 * (1 - t) * t * kx + t * t * tx
        y = (1 - t) ** 2 * hy + 2 * (1 - t) * t * ky + t * t * ty
        gx = 2 * (1 - t) * (kx - hx) + 2 * t * (tx - kx)
        gy = 2 * (1 - t) * (ky - hy) + 2 * t * (ty - ky)
        g = math.hypot(gx, gy) or 1
        gx, gy = gx / g, gy / g
        spine = t < 0.2
        size = (5.5 if spine else leaf * math.sin(math.pi * min(0.15 + t * 0.85, 0.96)) ** 0.6) * rng.uniform(0.85, 1.1)
        for side in (-1, 1):
            for rank, ang in ((0, rng.uniform(22, 32)), (1, rng.uniform(40, 52))):
                if rank and (spine or i % 3):
                    continue
                if sick and rng.random() < 0.28:            # leaflets lost
                    continue
                a = side * math.radians(ang)
                lx, ly = gx * math.cos(a) - gy * math.sin(a), gx * math.sin(a) + gy * math.cos(a)
                ln = size * (0.85 if rank else 1) * (rng.uniform(0.4, 0.8) if dead else 1)
                w = 0.9 if spine else (1.9 if not dead else 1.3)
                sag = ln * (0.18 if not (sick or dead) else 0.5)
                blades.append(blade(x, y, lx, ly, ln, w, sag))
                if sick and not spine and not dead and rng.random() < 0.75:
                    tips.append(blade(x, y, lx, ly, ln, w, sag, (rng.uniform(0.45, 0.7), 1.0)))
    return z, rib, "".join(blades), "".join(tips)


def trunk(cx, base, top, w0, w1, lean, pid):
    """A date palm's trunk: tapered, leaning a little, covered in the diamond pattern of old leaf bases ("boots")."""
    steps = 24
    left, right = [], []
    for i in range(steps + 1):
        t = i / steps
        y = base + (top - base) * t
        x = cx + lean * t * t
        w = w0 + (w1 - w0) * t + 2.5 * math.sin(t * 9)  * (1 - t) * 0.3
        left.append((x - w / 2, y))
        right.append((x + w / 2, y))
    body = "M" + " L".join(pts(*p) for p in left) + " L" + " L".join(pts(*p) for p in reversed(right)) + "Z"
    boots, lips = [], []
    y, row = base - 4, 0
    while y > top + 2:
        t = (y - base) / (top - base)
        x = cx + lean * t * t
        w = w0 + (w1 - w0) * t
        for c in (-1.5, -0.5, 0.5, 1.5):
            ox = x + (c + (0.5 if row % 2 else 0)) * w * 0.36
            a = w * 0.2
            boots.append(f"M{pts(ox - a, y)}Q{pts(ox, y - 5)} {pts(ox + a, y)}Q{pts(ox, y + 1.5)} {pts(ox - a, y)}Z")
            lips.append(f"M{pts(ox - a, y + .8)}Q{pts(ox, y + 3)} {pts(ox + a, y + .8)}")
        y -= 5.4
        row += 1
    stubs = []                                    # cut frond bases in a ring under the crown
    hx, hy = cx + lean, top
    for k in range(11):
        ang = -1.9 + 3.8 * k / 10
        ln = 13 + 4 * math.cos(ang)
        ex, ey = hx + math.sin(ang) * ln, hy + 9 - math.cos(ang) * ln * 0.5 + 6
        stubs.append(f"M{pts(hx - 3, hy + 9)}L{pts(ex - 2.4, ey)}L{pts(ex + 2.4, ey + 1)}L{pts(hx + 3, hy + 10)}Z")
    return (f'<clipPath id="{pid}-c"><path d="{body}"/></clipPath><path class="hp-t" d="{body}"/>'
            f'<g clip-path="url(#{pid}-c)"><path class="hp-boot" d="{"".join(boots)}"/><path class="hp-lip" d="{"".join(lips)}"/>'
            f'<rect class="hp-shade" x="{f(cx + lean - w1)}" y="{f(top)}" width="{f(w0 * 2)}" height="{f(base - top)}"/></g>'
            f'<path class="hp-stub" d="{"".join(stubs)}"/>'), (hx, hy)


def palm(cx, healthy):
    rng = random.Random(11 if healthy else 23)
    top = 106 if healthy else 114
    pid = "hp" if healthy else "sp"
    tr, (hx, hy) = trunk(cx, surface(cx) + 2, top, 22 if healthy else 19, 15, 6 if healthy else -4, pid)
    fronds = []
    if healthy:
        n = 28
        for k in range(n):
            u = (k + rng.uniform(0, 0.8)) / n                     # young fronds up top, old ones lower down
            elev = math.radians(78 - 120 * u ** 0.9)
            azim = k * 2.39996 + rng.uniform(-0.2, 0.2)            # golden angle round the trunk
            ln = rng.uniform(100, 124) * (0.8 if elev > 1.1 else 1)
            fronds.append((elev,) + frond(hx, hy, elev, azim, ln, rng))
        light, dark, young = "#86A06A", "#3C5537", "#A8B97C"
    else:
        n = 15
        for k in range(n):
            u = (k + rng.uniform(0, 0.8)) / n
            elev = math.radians(55 - 105 * u)
            azim = k * 2.39996 + rng.uniform(-0.3, 0.3)
            fronds.append((elev,) + frond(hx, hy, elev, azim, rng.uniform(70, 92), rng, sick=True))
        light, dark, young = "#C9AE66", "#86703F", "#B9A85E"
    dead = []
    if not healthy:                                                # a skirt of dead fronds hanging down the trunk
        for k in range(6):
            elev = math.radians(-70 - rng.uniform(0, 14))
            azim = -1.4 + 2.8 * k / 5 + rng.uniform(-0.15, 0.15)
            dead.append(frond(hx, hy + 6, elev, azim, rng.uniform(56, 70), rng, sick=True, dead=True))
    out = [f'<g class="{pid}">', tr]
    for z, rib, lv, _ in dead:
        out.append(f'<g class="sp-dead"><path class="rib" d="{rib}"/><path class="lf" d="{lv}"/></g>')
    out.append(f'<g class="hc-sway {pid}-crown" style="transform-origin:{f(hx)}px {f(hy)}px">')
    order = sorted(fronds, key=lambda r: r[1])
    dates_done = False
    for elev, z, rib, lv, tips in order:
        if healthy and not dates_done and z > -0.1:
            out.append(dates(hx, hy, rng))
            dates_done = True
        s = 0.5 + 0.5 * z
        col = mix(mix(dark, light, s), young, max(0.0, (elev - 0.7) / 0.7) * 0.6)
        out.append(f'<g fill="{col}" stroke="{mix(col, "#D8D29A" if healthy else "#E6D08A", 0.35)}"><path class="rib" d="{rib}"/><path class="lf" d="{lv}"/>'
                   + (f'<path class="burn" d="{tips}"/>' if tips else "") + "</g>")
    out.append(f'<ellipse class="crown-heart" cx="{f(hx)}" cy="{f(hy + 2)}" rx="7" ry="5"/>')
    out.append("</g></g>")
    return "".join(out), hx


def dates(hx, hy, rng):
    """Heavy date bunches on arched yellow stalks under the crown."""
    out = []
    for sx_, s in ((-1, 1.0), (1, 0.95), (-0.3, 0.9), (0.55, 0.85)):
        ex, ey = hx + sx_ * 17, hy + 18 * s
        stalk = f"M{pts(hx + sx_ * 2, hy + 4)}Q{pts(hx + sx_ * 15, hy + 1)} {pts(ex, ey)}"
        strands, fruit = [], []
        for j in range(9):
            x2, y2 = ex + rng.uniform(-8, 8), ey + rng.uniform(10, 20) * s
            strands.append(f"M{pts(ex, ey)}Q{pts((ex + x2) / 2, ey + 2)} {pts(x2, y2)}")
            for q in range(5):
                t = 0.3 + 0.7 * q / 4
                c = rng.choice(("#C2662A", "#B5561F", "#D48A34", "#A54A1C", "#C9752B"))
                fruit.append(f'<ellipse cx="{f(ex + (x2 - ex) * t + rng.uniform(-1.4, 1.4))}" cy="{f(ey + (y2 - ey) * t + 1)}" rx="1.9" ry="2.6" fill="{c}"/>')
        out.append(f'<path class="hp-stalk" d="{stalk}{"".join(strands)}"/><g class="hp-dates">{"".join(fruit)}</g>')
    return "".join(out)


# ------------------------------------------------------------------ roots
def roots(cx, healthy):
    """A date palm's roots: a dense mat of thin, fibrous roots from the trunk base; a few go deep toward the water."""
    rng = random.Random(5 if healthy else 9)
    y0 = surface(cx) + 3
    deep, fine = [], []
    count = 46 if healthy else 30
    for i in range(count):
        a = rng.uniform(-1.25, 1.25)            # angle from straight down
        if healthy:
            reach = rng.uniform(42, 110) if abs(a) > 0.55 else rng.uniform(70, 150)
        else:
            reach = rng.uniform(26, 62) if abs(a) > 0.55 else rng.uniform(34, 78)
        x, y = cx + rng.uniform(-8, 8), y0 + rng.uniform(0, 5)
        d = [f"M{pts(x, y)}"]
        seg = 6
        dirx, diry = math.sin(a), math.cos(a)
        for s in range(seg):
            step = reach / seg
            dirx += rng.uniform(-0.18, 0.18)
            diry += 0.05
            n = math.hypot(dirx, diry)
            dirx, diry = dirx / n, diry / n
            x, y = x + dirx * step, min(y + diry * step, WATER - 3)
            d.append(f"L{pts(x, y)}")
        path = "".join(d)
        (deep if (healthy and abs(a) < 0.45 and reach > 118) else fine).append(path)
    p = "hr" if healthy else "sr"
    out = [f'<path class="{p}" d="{"".join(fine)}"/>']
    if deep:
        out.append(f'<path class="{p} {p}-deep" d="{"".join(deep)}"/>')
        out.append(f'<path class="hc-up" d="{"".join(deep)}"/>')       # water rising up the deep roots
    return "".join(out)


# ------------------------------------------------------------------ salt
def salt(cx):
    rng = random.Random(3)
    crystals = []
    for i in range(150):
        r = abs(rng.gauss(0, 1)) * 44 + 4
        a = rng.uniform(-math.pi * 0.05, math.pi * 1.05)
        x = cx + math.cos(a) * r * 1.35
        y = surface(cx) + 10 + math.sin(a) * r * 1.05
        if y < surface(x) + 6 or y > WATER - 8:
            continue
        s = rng.uniform(1.1, 3.1)
        k = rng.randint(0, 5)
        crystals.append(f'<path class="c{k}" d="M{pts(x, y - s)}l{pts(s * .85, s)}l{pts(-s * .85, s)}l{pts(-s * .85, -s)}Z"/>')
    crust = []
    for i in range(34):                          # white crust on the surface round the sick palm
        x = cx + rng.uniform(-88, 88)
        w = rng.uniform(6, 22) * (1 - abs(x - cx) / 110)
        y = surface(x) - 0.6
        crust.append(f"M{pts(x - w / 2, y)}q{pts(w / 2, rng.uniform(-2.2, -0.8))} {pts(w, 0)}q{pts(-w / 2, 1.4)} {pts(-w, 0)}Z")
    return (f'<ellipse class="hc-haze" cx="{f(cx)}" cy="{f(surface(cx) + 52)}" rx="96" ry="66"/>'
            f'<g class="hc-salt">{"".join(crystals)}</g><path class="hc-crust" d="{"".join(crust)}"/>')


# ------------------------------------------------------------------ ground
def ground():
    top = "M0 %s" % f(surface(0)) + "".join(f"L{pts(x, surface(x))}" for x in range(10, W + 1, 10))
    soil = top + f"V{H}H0Z"
    layers = []
    for k, (y, amp) in enumerate(((286, 4), (322, 5), (356, 4))):
        d = "M0 %s" % f(y) + "".join(f"L{pts(x, y + amp * math.sin(x / (47 + 9 * k) + k))}" for x in range(10, W + 1, 10))
        layers.append(f'<path class="hc-band b{k}" d="{d}V{H}H0Z"/>')
    ripples = "".join(f"M{pts(x, surface(x) - 1.4)}q{pts(7, -2.2)} {pts(15, -0.4)}" for x in range(14, W - 20, 37))
    pebbles = []
    rng = random.Random(1)
    for _ in range(70):
        x, y = rng.uniform(0, W), rng.uniform(GROUND + 10, WATER - 6)
        pebbles.append(f'<ellipse cx="{f(x)}" cy="{f(y)}" rx="{f(rng.uniform(0.8, 2.6))}" ry="{f(rng.uniform(0.6, 1.6))}"/>')
    wave = "M-40 %s" % f(WATER) + "".join(f"q15 {('-3' if i % 2 else '3')} 30 0" for i in range(24))
    return (f'<path class="hc-soil" d="{soil}"/>{"".join(layers)}<g class="hc-peb">{"".join(pebbles)}</g>'
            f'<rect class="hc-wet" x="0" y="{WATER - 26}" width="{W}" height="26"/>'
            f'<rect class="hc-gw" x="0" y="{WATER}" width="{W}" height="{H - WATER}"/>'
            f'<path class="hc-wave" d="{wave}"/>'
            f'<path class="hc-lip" d="{top}"/><path class="hc-rip" d="{ripples}"/>')


def sky():
    d1 = "M0 205" + "".join(f"L{pts(x, 205 - 16 * math.sin(x / 95) ** 2 - 7 * math.sin(x / 37 + 1))}" for x in range(10, W + 1, 10)) + f"V{GROUND + 10}H0Z"
    d2 = "M0 222" + "".join(f"L{pts(x, 222 - 12 * math.sin(x / 70 + 2) ** 2)}" for x in range(10, W + 1, 10)) + f"V{GROUND + 10}H0Z"
    return (f'<rect class="hc-sky" width="{W}" height="{GROUND + 10}"/><circle class="hc-sun" cx="505" cy="70" r="120"/>'
            f'<path class="hc-d1" d="{d1}"/><path class="hc-d2" d="{d2}"/>')


def build() -> str:
    healthy, hx = palm(160, True)
    sick, sx = palm(446, False)
    defs = """<defs>
<linearGradient id="hc-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F3D2A2"/><stop offset=".75" stop-color="#FBE9CE"/><stop offset="1" stop-color="#FDF2E0"/></linearGradient>
<radialGradient id="hc-sun"><stop offset="0" stop-color="#FFF7E6" stop-opacity=".95"/><stop offset=".35" stop-color="#FFE9C4" stop-opacity=".5"/><stop offset="1" stop-color="#FFE9C4" stop-opacity="0"/></radialGradient>
<linearGradient id="hc-soil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C98B4F"/><stop offset=".45" stop-color="#A86C3C"/><stop offset="1" stop-color="#6E4226"/></linearGradient>
<linearGradient id="hc-gw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6FA9B8"/><stop offset="1" stop-color="#3C7487"/></linearGradient>
<linearGradient id="hc-wet" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4A2C18" stop-opacity="0"/><stop offset="1" stop-color="#3E2614" stop-opacity=".4"/></linearGradient>
<radialGradient id="hc-haze"><stop offset="0" stop-color="#FFFDF5" stop-opacity=".5"/><stop offset=".6" stop-color="#FFFDF5" stop-opacity=".2"/><stop offset="1" stop-color="#FFFDF5" stop-opacity="0"/></radialGradient>
<linearGradient id="hp-shade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#1E1208" stop-opacity=".35"/></linearGradient>
<linearGradient id="hp-t" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6B4A2C"/><stop offset=".45" stop-color="#9C7445"/><stop offset="1" stop-color="#5A3C22"/></linearGradient>
<filter id="hc-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 .2  0 0 0 0 .12  0 0 0 0 .05  0 0 0 .55 -.18"/><feComposite in2="SourceGraphic" operator="in"/></filter>
<clipPath id="hc-below"><rect x="0" y="0" width="600" height="430"/></clipPath>
</defs>"""
    return (f'<svg viewBox="0 0 {W} {H}" role="img" aria-label="{{{{hm.alt}}}}" focusable="false" class="hc-art">{defs}'
            f'{sky()}{ground()}<rect class="hc-tex" x="0" y="{GROUND - 6}" width="{W}" height="{H - GROUND + 6}" filter="url(#hc-grain)"/>'
            f'{roots(hx - 6, True)}{salt(sx)}{roots(sx + 4, False)}{healthy}{sick}</svg>')


if __name__ == "__main__":
    OUT.write_text(build() + "\n", encoding="utf-8")
    print("wrote", OUT, f"{OUT.stat().st_size / 1024:.1f} KB")
