"""Drawings for the website, written as SVG text: the hero scene (day and night), the dune band
with walking camels and flying birds, the Orion overlay for the night theme, and the mascot.

All of it is decoration: aria-hidden, pure SVG + CSS animation (no video, no script). CSS in
site/assets/style.css animates the legs, wings and paths; under prefers-reduced-motion every
animation stops and the scene stays on one still frame; in Lite mode the animals are hidden.
Illustrations only, not a record of wildlife on any farm.

Used by scripts/build_site.py. Strings in {{...}} are filled in by the build, per language.
"""
from __future__ import annotations


def _rng(seed: int):
    s = seed

    def r():
        nonlocal s
        s = (s * 16807) % 2147483647
        return s / 2147483647
    return r


# ---------------- shared gradients ----------------
DEFS = """
  <linearGradient id="g-fur" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#E2B077"/><stop offset=".45" stop-color="#C98E52"/><stop offset="1" stop-color="#9C6334"/>
  </linearGradient>
  <linearGradient id="g-fur-far" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#B07A47"/><stop offset="1" stop-color="#7E4E2A"/>
  </linearGradient>
  <radialGradient id="g-fur-hi" cx=".45" cy=".25" r=".6">
    <stop offset="0" stop-color="#FFE4B8" stop-opacity=".75"/><stop offset="1" stop-color="#FFE4B8" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="g-frond" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#7FA94F"/><stop offset=".6" stop-color="#4E7A35"/><stop offset="1" stop-color="#335726"/>
  </linearGradient>
  <linearGradient id="g-frond2" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#93B95E"/><stop offset="1" stop-color="#4A7232"/>
  </linearGradient>
  <linearGradient id="g-trunk" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#6E4E33"/><stop offset=".5" stop-color="#9A7350"/><stop offset="1" stop-color="#6A4A30"/>
  </linearGradient>
  <linearGradient id="g-houbara" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#D8B57E"/><stop offset=".55" stop-color="#C29A62"/><stop offset="1" stop-color="#F4EEE2"/>
  </linearGradient>
  <linearGradient id="g-wing" x1="1" y1="1" x2="0" y2="0">
    <stop offset="0" stop-color="#CDA772"/><stop offset=".55" stop-color="#B48A55"/><stop offset=".62" stop-color="#2A2420"/><stop offset="1" stop-color="#15110E"/>
  </linearGradient>
  <linearGradient id="g-falcon" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#5D6C7B"/><stop offset=".5" stop-color="#46525E"/><stop offset="1" stop-color="#2F3943"/>
  </linearGradient>
"""

# The original palm (kept: used by small icons) plus a two-tone palm with a trunk and shaded fronds.
PALM2 = """
  <symbol id="palm2" viewBox="0 0 100 160">
    <path fill="url(#g-trunk)" d="M50 160 C52 122 47 86 52 52 L58 52 C54 86 59 122 58 160 Z"/>
    <path fill="#5B3F28" opacity=".35" d="M50 70h8M49 84h9M49 98h9M49 112h9M50 126h8M50 140h8" stroke="#5B3F28" stroke-width="1.6"/>
    <g fill="url(#g-frond)">
      <path d="M54 48 C36 38 14 42 0 60 C16 48 34 46 54 52 Z"/>
      <path d="M54 48 C40 28 22 20 8 22 C24 28 38 36 54 50 Z"/>
      <path d="M55 50 C74 44 92 52 98 70 C86 58 72 54 56 54 Z"/>
      <path d="M53 50 C40 52 26 64 20 80 C30 66 42 58 54 54 Z"/>
    </g>
    <g fill="url(#g-frond2)">
      <path d="M54 48 C50 28 40 12 30 4 C40 16 48 30 55 48 Z"/>
      <path d="M54 48 C60 26 72 12 84 8 C72 20 62 32 56 50 Z"/>
      <path d="M55 48 C72 32 90 30 100 40 C86 36 72 40 56 52 Z"/>
    </g>
    <g fill="#9A4F1E"><circle cx="50" cy="58" r="3"/><circle cx="56" cy="60" r="3"/><circle cx="53" cy="64" r="3"/></g>
  </symbol>
"""


def camel(x: float, y: float, s: float = 1.0, phase: float = 0.0) -> str:
    """A dromedary walking to the right (a pace: both left legs, then both right legs).
    (x, y) is where the front feet touch the ground. Local drawing: feet at y = 91."""
    d = f"animation-delay:{-phase:.2f}s"
    leg = ("M-5 -2 C-6 8 -4 14 -3 18 C-3 20 -2.5 22 -2.5 24 L-2 32 C-2.6 33.6 -2 35 0 35 "
           "L4.6 35 C5.2 34 4.2 33 2.6 32 L2.6 24 C2.6 22 3 20 3.6 18 C4.6 12 6 6 5 -2 Z")

    def lg(hx, hy, cls, fill):
        return (f'<g transform="translate({hx} {hy})"><g class="leg {cls}" style="{d}">'
                f'<path fill="{fill}" d="{leg}"/></g></g>')
    return f"""<g class="camel" transform="translate({x - 74 * s:.1f} {y - 91 * s:.1f}) scale({s})">
    {lg(38, 55, "lb", "url(#g-fur-far)")}{lg(76, 54, "lb", "url(#g-fur-far)")}
    <path d="M25 45 C21 49 20 55 22 61" fill="none" stroke="#7E4E2A" stroke-width="2.2" stroke-linecap="round"/>
    <g class="neck" style="{d}">
      <path fill="url(#g-fur)" d="M76 40 C84 36 88 28 90 20 C91 15 95 11 100 12 L108 15 C111 16 111.5 19.5 108.5 21 L101 21.5 C98 22.5 97 26 96 30 C94 40 89 48 82 52 Z"/>
      <path fill="#8A5530" d="M98 12.5 L96.5 7.5 L100.5 10.5 Z"/>
      <circle cx="102" cy="15.4" r="1.1" fill="#2A1A10"/>
    </g>
    <path fill="url(#g-fur)" d="M24 50 C20 40 28 33 37 32 C40 18 56 12 64 26 C70 28 77 31 81 38 C85 46 82 55 74 58 L36 59 C28 59 24 56 24 50 Z"/>
    <path fill="url(#g-fur-hi)" d="M37 32 C40 18 56 12 64 26 C58 24 48 26 40 34 Z"/>
    {lg(33, 55, "la", "url(#g-fur)")}{lg(72, 54, "la", "url(#g-fur)")}
  </g>"""


def houbara(x: float, y: float, s: float = 1.0, phase: float = 0.0) -> str:
    """A houbara bustard in flight, to the right: sandy back, white belly, black wing tips."""
    d = f"animation-delay:{-phase:.2f}s"
    wing = ("M0 0 C-4 -10 -12 -18 -25 -22 C-21 -16 -15 -8 -7 2 Z")
    patch = "M-12.5 -11 C-14.5 -14 -16.5 -16 -18.5 -17 C-16.5 -13 -14.5 -10 -11.5 -8 Z"
    return f"""<g class="houbara" transform="translate({x:.1f} {y:.1f}) scale({s})">
    <g transform="translate(40 16)"><g class="wing" style="{d}"><path fill="#7A5E3C" d="{wing}" transform="scale(.8)"/></g></g>
    <path fill="#8B6B43" d="M15 19 L4 16.5 L6.5 24.5 L15 22 Z"/>
    <path fill="url(#g-houbara)" d="M14 20 C20 15 34 14 44 16 C48 16 52 14 55 12 C58 10 62 10 64 12 L69.5 13.2 L64 14.6 C61 15.6 58 17 55 19 C48 24 30 26 14 22 Z"/>
    <path d="M53 13.5 C51.5 16.5 50.5 19 49.5 21.5" stroke="#231B15" stroke-width="1.7" fill="none" stroke-linecap="round"/>
    <circle cx="62" cy="12.2" r=".9" fill="#1A120C"/>
    <g transform="translate(36 17)"><g class="wing" style="{d}"><path fill="url(#g-wing)" d="{wing}"/><path fill="#F7F2E8" d="{patch}"/></g></g>
  </g>"""


def falcon(x: float, y: float, s: float = 1.0) -> str:
    """A peregrine falcon gliding, seen from below: long pointed wings, barred pale underside."""
    return f"""<g class="falcon-bird" transform="translate({x:.1f} {y:.1f}) scale({s})">
    <path fill="url(#g-falcon)" d="M45 11 C48 11 50 14 49.4 17.5 L60 16 C70 14 81 14.5 92 19.5 C81 21 70 22 62 25 L52.5 26.5 L51.5 34 L56 41 L34 41 L38.5 34 L37.5 26.5 L28 25 C20 22 9 21 -2 19.5 C9 14.5 20 14 30 16 L40.6 17.5 C40 14 42 11 45 11 Z"/>
    <path d="M30 18.5 C36 20 41 21 44 22 M60 18.5 C54 20 49 21 46 22 M41 24 h8 M41.5 27.5 h7 M42 31 h6" stroke="#D9D3C6" stroke-width="1.1" fill="none" opacity=".75"/>
    <path d="M43 14.5 C42.5 17 43 19 44.5 20 M47 14.5 C47.5 17 47 19 45.5 20" stroke="#1E252C" stroke-width="1.6" fill="none"/>
  </g>"""


def palm(x, y, h, cls="") -> str:
    w = h * 100 / 160
    return f'<use href="#palm2" x="{x - w / 2:.0f}" y="{y - h:.0f}" width="{w:.0f}" height="{h:.0f}" class="{cls}"/>'


def bush(x, y, r, fill="#6C8F48") -> str:
    return (f'<path fill="{fill}" d="M{x - r} {y} C{x - r} {y - r * .9} {x - r * .3} {y - r * 1.2} {x} {y - r * .9} '
            f'C{x + r * .4} {y - r * 1.3} {x + r} {y - r * .8} {x + r} {y} Z"/>')


def stars(n=150, w=1440, h=460, seed=3) -> str:
    r = _rng(seed)
    out = []
    for i in range(n):
        x, y = r() * w, r() ** 1.3 * h
        rad = 0.5 + r() ** 3 * 1.7
        cls = ' class="tw"' if i % 7 == 0 else ""
        dl = f' style="animation-delay:{-r() * 6:.2f}s"' if cls else ""
        out.append(f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{rad:.2f}"{cls}{dl}/>')
    return "".join(out)


def carpet() -> str:
    """A flying carpet woven in a Sadu pattern (red, black and cream), with tassels."""
    weave = "".join(f'<path d="M{12 + i * 14} 6 l7 8 l-7 8 l-7 -8 z" fill="#F3E6CF"/>' for i in range(9))
    tassels = "".join(f'<path d="M0 {4 + i * 6} l-7 1.5 M140 {4 + i * 6} l7 1.5"/>' for i in range(5))
    return f"""<g class="carpet"><g class="carpet-wave">
      <path fill="#000" opacity=".25" d="M6 34 C40 40 100 40 134 34 L130 40 C100 46 40 46 10 40 Z" transform="translate(0 18)"/>
      <path fill="#8E2A1E" d="M0 0 C30 -6 60 4 90 -2 C110 -6 128 -2 140 0 L140 28 C128 26 110 22 90 26 C60 32 30 22 0 28 Z"/>
      <path fill="#24170F" d="M0 3 C30 -3 60 7 90 1 C110 -3 128 1 140 3 L140 6 C128 4 110 0 90 4 C60 10 30 0 0 6 Z M0 22 C30 16 60 26 90 20 C110 16 128 20 140 22 L140 25 C128 23 110 19 90 23 C60 29 30 19 0 25 Z"/>
      <g transform="translate(0 0) skewY(-1)">{weave}</g>
      <g stroke="#E8B65A" stroke-width="1.6" stroke-linecap="round">{tassels}</g>
    </g></g>"""


def hero_art() -> str:
    """The home page scene, 1440 x 780, drawn once for both themes (CSS shows the right sky)."""
    grove = "".join([
        palm(800, 520, 118), palm(846, 512, 96), palm(884, 524, 132), palm(930, 516, 104), palm(972, 526, 140),
        palm(1018, 514, 98), palm(1060, 522, 124), palm(1104, 512, 92), palm(1146, 520, 112), palm(1190, 514, 86),
    ])
    shrubs = "".join([bush(820, 522, 16), bush(900, 528, 20, "#5D8040"), bush(990, 530, 18), bush(1080, 526, 22, "#5D8040"),
                      bush(1170, 524, 16), bush(760, 526, 12, "#7A9A52")])
    near_palms = "".join([palm(1290, 650, 210, "sway"), palm(1370, 660, 250, "sway s2"), palm(1236, 664, 150, "sway s3"), palm(96, 668, 170, "sway s2")])
    caravan = "".join([camel(0, 0, 0.82, 0.0), f'<g transform="translate(-92 2)">{camel(0, 0, 0.82, 0.55)}</g>',
                       f'<g transform="translate(-160 5)">{camel(0, 0, 0.5, 0.3)}</g>'])
    flock = "".join([houbara(0, 0, 0.9, 0), houbara(-58, 26, 0.8, 0.22), houbara(-30, 52, 0.72, 0.4)])
    return f"""<svg class="hero-art" viewBox="0 0 1440 780" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#F1B98A"/><stop offset=".55" stop-color="#F8DDB6"/><stop offset="1" stop-color="#FBEBD3"/>
      </linearGradient>
      <linearGradient id="sky-n" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#070826"/><stop offset=".55" stop-color="#1A1B4B"/><stop offset="1" stop-color="#3B2A55"/>
      </linearGradient>
      <radialGradient id="sun" cx=".5" cy=".5" r=".5">
        <stop offset="0" stop-color="#FFF6E4"/><stop offset=".6" stop-color="#FFE3B3" stop-opacity=".9"/><stop offset="1" stop-color="#FFE3B3" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="moon-glow" cx=".5" cy=".5" r=".5">
        <stop offset="0" stop-color="#FFF4D6" stop-opacity=".5"/><stop offset="1" stop-color="#FFF4D6" stop-opacity="0"/>
      </radialGradient>
      <mask id="crescent"><rect width="200" height="200" fill="#fff"/><circle cx="118" cy="88" r="44" fill="#000"/></mask>
    </defs>
    <rect class="sky-day" width="1440" height="780" fill="url(#sky)"/>
    <rect class="sky-night" width="1440" height="780" fill="url(#sky-n)"/>
    <g class="night-only stars" fill="#FFF8E7">{stars()}</g>
    <g class="night-only moon" transform="translate(1170 95)">
      <circle cx="100" cy="100" r="100" fill="url(#moon-glow)"/>
      <circle cx="100" cy="100" r="46" fill="#FFF1CC" mask="url(#crescent)" transform="translate(0 0)"/>
    </g>
    <g class="day-only">
      <circle class="sun-glow" cx="1180" cy="300" r="150" fill="url(#sun)"/>
      <circle cx="1180" cy="300" r="58" fill="#FFF3DC"/>
    </g>
    <g class="anim falcon" transform="translate(900 110)"><g class="glide">{falcon(0, 0, 1.1)}</g></g>
    <g class="anim night-only carpet-path" transform="translate(1000 300)"><g class="drift">{carpet()}</g></g>
    <g transform="translate(0 140)">
      <g class="layer" data-depth="0.08"><path class="d1" d="M0 390 C180 320 380 330 560 370 S940 290 1160 330 S1380 370 1440 350 V640 H0 Z"/></g>
      <g class="layer" data-depth="0.16">
        <path class="d2" d="M0 460 C240 390 460 430 700 450 S1100 380 1440 440 V640 H0 Z"/>
        <g class="grove">{grove}</g>{shrubs}
        <g class="anim flock-path" transform="translate(640 400)"><g class="fly">{flock}</g></g>
      </g>
      <g class="layer" data-depth="0.26">
        <path class="d3" d="M0 540 C300 480 620 540 920 515 S1300 470 1440 505 V640 H0 Z"/>
        <path class="d3-hi" fill="none" stroke-width="2" opacity=".6" d="M260 535 C380 520 500 505 640 508"/>
        <g class="anim caravan-path" transform="translate(470 516)"><g class="walk">{caravan}</g></g>
        {near_palms}
      </g>
    </g>
  </svg>"""


def scene_band() -> str:
    """A low dune strip with palms, a small caravan and birds: used at the top of each door page."""
    palms = "".join([palm(1120, 118, 76), palm(1160, 122, 96), palm(1204, 118, 70), palm(1250, 124, 88),
                     palm(150, 122, 70), palm(186, 126, 52)])
    caravan = "".join([camel(0, 0, 0.5, 0.0), f'<g transform="translate(-58 1)">{camel(0, 0, 0.5, 0.5)}</g>'])
    flock = "".join([houbara(0, 0, 0.55, 0), houbara(-36, 16, 0.5, 0.3)])
    return f"""<svg class="band-art" viewBox="0 0 1440 150" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
    <g class="night-only stars" fill="#FFF8E7">{stars(40, 1440, 80, 9)}</g>
    <path class="d1" d="M0 96 C200 70 380 84 560 92 S940 64 1160 80 S1380 92 1440 86 V150 H0 Z"/>
    <g class="anim flock-path band-flock" transform="translate(520 70)"><g class="fly">{flock}</g></g>
    {palms}
    <path class="d2" d="M0 124 C240 104 460 116 700 120 S1100 100 1440 118 V150 H0 Z"/>
    <g class="anim caravan-path band-caravan" transform="translate(560 118)"><g class="walk">{caravan}</g></g>
  </svg>"""


# Orion as seen from the northern hemisphere (Betelgeuse upper left, Rigel lower right).
# Positions are a simple drawing of the constellation's shape, in % of the box.
ORION = [
    ("betelgeuse", 20, 14, 3.2, "#FFB27A"), ("bellatrix", 66, 19, 2.4, "#DDE8FF"), ("meissa", 44, 4, 1.8, "#E6EEFF"),
    ("alnitak", 37, 51, 2.3, "#E6EEFF"), ("alnilam", 46, 48, 2.4, "#E6EEFF"), ("mintaka", 55, 45, 2.1, "#E6EEFF"),
    ("saiph", 32, 90, 2.2, "#DDE8FF"), ("rigel", 72, 86, 3.0, "#CFE0FF"),
]
LINES = [("betelgeuse", "meissa"), ("meissa", "bellatrix"), ("betelgeuse", "alnitak"), ("bellatrix", "mintaka"),
         ("alnitak", "alnilam"), ("alnilam", "mintaka"), ("alnitak", "saiph"), ("mintaka", "rigel")]


def orion() -> str:
    pos = {k: (x, y) for k, x, y, *_ in ORION}
    lines = "".join(f'<line x1="{pos[a][0]}" y1="{pos[a][1]}" x2="{pos[b][0]}" y2="{pos[b][1]}"/>' for a, b in LINES)
    glows = "".join(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{c}"/>' for _, x, y, r, c in ORION)
    # The three belt stars are too close together to tap one by one, so the belt is one button (at Alnilam).
    belt = ("alnitak", "alnilam", "mintaka")
    stars = [(k, x, y) for k, x, y, *_ in ORION if k not in belt] + [("alnilam", pos["alnilam"][0], pos["alnilam"][1])]
    def tip(k): return " ".join(f"{{{{orion.{b}}}}}" for b in belt) if k == "alnilam" else f"{{{{orion.{k}}}}}"
    def name(k): return ", ".join(f"{{{{orion.{b}_n}}}}" for b in belt) if k == "alnilam" else f"{{{{orion.{k}_n}}}}"
    btns = "".join(
        f'<button type="button" class="ori-star{" ori-belt" if k == "alnilam" else ""}" style="left:{x}%;top:{y}%" aria-expanded="false" '
        f'aria-controls="ori-tip" data-tip="{tip(k)}"><span class="sr-only">{name(k)}</span></button>'
        for k, x, y in stars)
    return f"""<div class="orion night-only" role="group" aria-label="{{{{orion.aria}}}}">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <g stroke="#C9D6FF" stroke-width=".35" opacity=".45" vector-effect="non-scaling-stroke">{lines}</g>
      <g class="ori-glow">{glows}</g>
    </svg>
    {btns}
    <p class="ori-tip" id="ori-tip" role="status" hidden></p>
  </div>"""


def mascot(size_class: str = "") -> str:
    """The assistant's mascot: a camel in sunglasses, head and shoulders, shaded like a glossy
    illustration (layered gradients, rim light and fur strokes). A design preview."""
    fur = "".join(f'<path d="{p}"/>' for p in [
        "M92 150 C96 160 98 170 98 182", "M104 152 C107 163 108 174 107 186", "M150 152 C147 164 146 176 147 188",
        "M162 150 C158 162 157 172 158 184", "M88 118 C92 124 94 130 94 136", "M170 118 C166 124 164 130 164 136",
        "M100 52 C104 48 110 46 116 46", "M146 48 C152 48 158 52 162 56"])
    return f"""<svg class="mascot {size_class}" viewBox="0 0 240 240" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id="m-head" cx=".42" cy=".3" r=".75">
        <stop offset="0" stop-color="#F3C891"/><stop offset=".5" stop-color="#D9A061"/><stop offset="1" stop-color="#A9693A"/>
      </radialGradient>
      <linearGradient id="m-neck" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#C98D52"/><stop offset="1" stop-color="#8F582F"/>
      </linearGradient>
      <radialGradient id="m-muzzle" cx=".5" cy=".35" r=".7">
        <stop offset="0" stop-color="#FBE3C0"/><stop offset=".7" stop-color="#E7BE8A"/><stop offset="1" stop-color="#C99660"/>
      </radialGradient>
      <linearGradient id="m-tuft" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#B9773F"/><stop offset="1" stop-color="#7F4A25"/>
      </linearGradient>
      <linearGradient id="m-lens" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#3A4E6E"/><stop offset=".45" stop-color="#15202F"/><stop offset="1" stop-color="#0B1119"/>
      </linearGradient>
      <linearGradient id="m-frame" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#4A3A2C"/><stop offset="1" stop-color="#16100B"/>
      </linearGradient>
      <filter id="m-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter>
    </defs>
    <ellipse cx="128" cy="232" rx="70" ry="8" fill="#3B2412" opacity=".18"/>
    <path fill="url(#m-neck)" d="M84 240 C84 206 92 178 104 156 L156 152 C168 176 176 206 176 240 Z"/>
    <path fill="#FFE3B6" opacity=".35" d="M156 152 C168 176 176 206 176 240 L168 240 C166 206 160 178 150 158 Z"/>
    <g fill="none" stroke="#7A4524" stroke-width="1.4" stroke-linecap="round" opacity=".35">{fur}</g>
    <path fill="#B47A45" d="M84 64 C72 50 70 38 78 31 C88 34 96 46 98 58 Z"/>
    <path fill="#E8B985" d="M85 59 C78 49 77 42 80 37 C86 41 91 49 92 56 Z"/>
    <path fill="#B47A45" d="M174 64 C186 50 188 38 180 31 C170 34 162 46 160 58 Z"/>
    <path fill="#E8B985" d="M173 59 C180 49 181 42 178 37 C172 41 167 49 166 56 Z"/>
    <path fill="url(#m-head)" d="M80 82 C80 50 104 32 130 32 C158 32 180 52 180 82 C180 100 174 112 170 124 C176 140 180 154 176 168 C172 188 152 200 130 200 C106 200 88 188 84 170 C80 154 84 140 90 126 C83 112 80 98 80 82 Z"/>
    <path fill="#8F542B" opacity=".28" d="M90 126 C84 140 80 154 84 170 C88 188 106 200 130 200 C112 194 100 182 98 166 C96 150 100 138 104 128 Z"/>
    <path fill="#FFF0D6" opacity=".55" filter="url(#m-soft)" d="M104 52 C114 44 136 42 148 50 C138 50 120 54 110 62 Z"/>
    <path fill="none" stroke="#FFE7C2" stroke-width="2.5" opacity=".7" stroke-linecap="round" d="M176 76 C178 92 174 106 168 120"/>
    <path fill="url(#m-tuft)" d="M100 48 C98 30 112 20 124 26 C126 14 144 12 150 24 C160 18 172 28 166 40 C172 44 170 52 164 54 C150 44 118 42 100 48 Z"/>
    <path fill="none" stroke="#D99E62" stroke-width="1.6" stroke-linecap="round" opacity=".8" d="M112 36 C116 30 122 28 126 30 M134 26 C140 22 146 24 148 28 M154 34 C158 32 162 34 164 38"/>
    <ellipse fill="url(#m-muzzle)" cx="130" cy="168" rx="42" ry="30"/>
    <path fill="#FFF7EA" opacity=".55" filter="url(#m-soft)" d="M110 152 C120 146 140 146 150 152 C140 154 122 156 110 152 Z"/>
    <path fill="none" stroke="#5A3218" stroke-width="3" stroke-linecap="round" d="M110 160 C113 155 119 155 121 161 M150 160 C147 155 141 155 139 161"/>
    <path fill="none" stroke="#6A3A1C" stroke-width="2.4" stroke-linecap="round" d="M130 168 L130 178 M106 182 C116 192 144 192 154 182"/>
    <path fill="#C27E6A" d="M114 186 C122 196 138 196 146 186 C140 190 120 190 114 186 Z"/>
    <path fill="none" stroke="#3E2414" stroke-width="2" stroke-linecap="round" d="M98 74 l-3 -6 M104 72 l-1 -7 M110 72 l1 -7 M150 72 l-1 -7 M156 72 l1 -7 M162 74 l3 -6"/>
    <path fill="none" stroke="url(#m-frame)" stroke-width="4" stroke-linecap="round" d="M86 90 L80 86 M174 90 L180 86"/>
    <path fill="url(#m-lens)" stroke="url(#m-frame)" stroke-width="4" d="M86 84 C86 76 94 74 108 74 C122 74 128 78 128 86 C128 100 120 108 106 108 C94 108 86 98 86 84 Z"/>
    <path fill="url(#m-lens)" stroke="url(#m-frame)" stroke-width="4" d="M174 84 C174 76 166 74 152 74 C138 74 132 78 132 86 C132 100 140 108 154 108 C166 108 174 98 174 84 Z"/>
    <path fill="none" stroke="url(#m-frame)" stroke-width="4" d="M127 84 C129 80 131 80 133 84"/>
    <path fill="#FFFFFF" opacity=".55" d="M93 82 C96 78 104 77 110 78 L98 98 C94 95 92 88 93 82 Z"/>
    <path fill="#FFFFFF" opacity=".5" d="M140 80 C146 77 156 77 162 79 L148 100 C142 96 139 88 140 80 Z"/>
    <path fill="#9FD4FF" opacity=".35" d="M112 100 C118 98 122 94 124 88 C124 96 120 104 112 106 Z"/>
    <path fill="#9FD4FF" opacity=".3" d="M158 100 C164 98 168 94 170 88 C170 96 166 104 158 106 Z"/>
  </svg>"""


def art_defs() -> str:
    """Gradients and the two-tone palm, defined once per page (in the hidden defs block)."""
    return f"<defs>{DEFS}</defs>{PALM2}"
