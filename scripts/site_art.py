"""Drawings for the website, written as SVG text: the hero scene (day and night), the dune band
with walking camels and flying birds, the Orion overlay for the night theme, and the mascot.

All of it is decoration: aria-hidden, pure SVG + CSS animation (no video, no script). CSS in
site/assets/style.css animates the legs, wings and paths; under prefers-reduced-motion every
animation stops and the scene stays on one still frame; in Lite mode the animals are hidden.
Illustrations only, not a record of wildlife on any farm.

Used by scripts/build_site.py. Strings in {{...}} are filled in by the build, per language.
"""
from __future__ import annotations

from pathlib import Path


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
    <stop offset="0" stop-color="#D2AE7A"/><stop offset="1" stop-color="#A87F4C"/>
  </linearGradient>
  <pattern id="p-bars" width="1.8" height="1.8" patternUnits="userSpaceOnUse">
    <rect width=".6" height="1.8" fill="#3A4047" opacity=".32"/>
  </pattern>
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


def _leg(L: float) -> str:
    """One camel leg, hanging from its top joint at (0, 0) to the ground at y = L: a broad thigh
    tapering to a knobbly knee half-way down, a thin cannon bone and a wide, flat foot pad."""
    k, c, f = 0.5 * L, 0.66 * L, 0.9 * L
    return (f"M-4 0 C-4.4 {0.22 * L:.1f} -3.2 {0.4 * L:.1f} -2.7 {k:.1f} C-3.3 {k + 2:.1f} -2.2 {k + 4:.1f} -1.7 {c:.1f} "
            f"L-1.7 {f:.1f} C-2.8 {f + 1.2:.1f} -3.4 {L - 1:.1f} -2.6 {L:.1f} L5.4 {L:.1f} C6.4 {L - 1:.1f} 5.4 {f + 1:.1f} 2.1 {f:.1f} "
            f"L2.1 {c:.1f} C2.8 {k + 4:.1f} 3.7 {k + 2:.1f} 3.2 {k:.1f} C3.8 {0.4 * L:.1f} 4.8 {0.22 * L:.1f} 4.4 0 Z")


def camel(x: float, y: float, s: float = 1.0, phase: float = 0.0) -> str:
    """A dromedary walking to the right. Proportions follow photographs of standing and walking
    dromedaries: one broad hump centred over the body, legs about as long as the body is deep,
    knobbly knees, wide feet, and a long neck that dips forward before rising to a small head.
    It paces: both legs on one side move together, then both on the other.
    (x, y) is where the front feet touch the ground. Local drawing: feet at y = 91."""
    d = f"animation-delay:{-phase:.2f}s"

    def lg(hx, hy, cls, fill):
        return (f'<g transform="translate({hx} {hy})"><g class="leg {cls}" style="{d}">'
                f'<path fill="{fill}" d="{_leg(91 - hy)}"/></g></g>')
    return f"""<g class="camel" transform="translate({x - 74 * s:.1f} {y - 91 * s:.1f}) scale({s})">
    {lg(36, 49, "lb", "url(#g-fur-far)")}{lg(76, 47, "lb", "url(#g-fur-far)")}
    {lg(32, 49, "la", "url(#g-fur)")}{lg(72, 47, "la", "url(#g-fur)")}
    <path d="M23 41 C19.5 46 19 53 20.5 60" fill="none" stroke="#7E4E2A" stroke-width="2" stroke-linecap="round"/>
    <path d="M20.5 58 L19 64 L22.5 63.5 Z" fill="#5E3A1E"/>
    <g class="neck" style="{d}">
      <path fill="url(#g-fur)" d="M74 33 C82 35 88 41 92.5 40.5 C96.5 39.5 98.5 30 99.5 20 C100 15 104 12.5 108 13 L115.5 15.6 C118.5 16.6 118.6 20.4 115.6 21.4 L109.5 22.6 C106.5 23.4 105.2 25.5 104.8 29 C104 40 100 51 92 54.5 C88 56 83 55 79 52 Z"/>
      <path fill="#8A5530" d="M102 13.6 L100.6 8.8 L104.6 11.6 Z"/>
      <circle cx="108.4" cy="16.6" r="1.1" fill="#2A1A10"/>
      <path d="M115.6 18.2 l1.4 .2" stroke="#5A3418" stroke-width=".9" stroke-linecap="round"/>
    </g>
    <path fill="url(#g-fur)" d="M24 40 C26 33 32 30 38 29.5 C43 13 59 9 67 25 C72 27 78 30 81 35 C85 41 85 49 80 53 C76 56 70 56.5 64 56.5 L40 56.5 C32 56.5 25 55 22.5 50 C21.5 47 22 43 24 40 Z"/>
    <path fill="url(#g-fur-hi)" d="M40 27 C45 15 58 11 64 21 C58 17 48 18 41.5 28.5 Z" opacity=".8"/>
      </g>"""


def houbara(x: float, y: float, s: float = 1.0, phase: float = 0.0) -> str:
    """A houbara bustard in flight, to the right. After photographs of the bird on the ground and
    field-guide flight descriptions: a heavy, level body, the long pale neck held straight out
    with its black side stripe, and broad, rounded wings, sandy and mottled on the inner half,
    black at the hand with a white flash at the base of the flight feathers."""
    d = f"animation-delay:{-phase:.2f}s"
    wing = ("M0 0 C2 -9 1 -18 -2 -26 C-4 -32 -8 -37 -13 -39.5 C-17 -41 -20.5 -39.5 -21 -36 "
            "C-19.5 -28 -18 -18 -16.5 -10 C-15.5 -5 -13.5 -1.5 -11 1 Z")
    hand = ("M-2 -26 C-4 -32 -8 -37 -13 -39.5 C-17 -41 -20.5 -39.5 -21 -36 C-20.4 -32 -19.8 -28 -19.2 -24.5 "
            "C-13 -25 -7 -25.5 -2 -26 Z")
    flash = "M-5 -26 C-7.5 -29.5 -10.5 -32.5 -14 -34.2 C-13.6 -31 -13.2 -28 -12.8 -25.4 Z"
    mott = ("M-6 -6 l1.6 -1 M-10 -9 l1.6 -1 M-13 -4 l1.6 -1 M-8 -15 l1.6 -1 M-14 -12 l1.6 -1 "
            "M-12 -19 l1.6 -1 M-16 -18 l1.6 -1 M-5 -12 l1.6 -1 M-9 -21 l1.6 -1")

    def w(fill_inner, extra=""):
        return (f'<g class="wing" style="{d}"><path fill="{fill_inner}" d="{wing}"/>'
                f'<path fill="#1F1A16" d="{hand}"/>{extra}</g>')
    near_extra = (f'<path fill="#F6F0E4" d="{flash}"/>'
                  f'<path d="{mott}" stroke="#6B4E2E" stroke-width="1.1" stroke-linecap="round" opacity=".8"/>')
    return f"""<g class="houbara" transform="translate({x:.1f} {y:.1f}) scale({s})">
    <g transform="translate(34 15)">{w("#8E6E46")}</g>
    <path fill="#9C7A4E" d="M10 18.5 L1 15.5 L2.5 24.5 L10 23.5 Z"/>
    <path fill="url(#g-houbara)" d="M8 20 C10 14 22 11.5 36 12.5 C41 13 45 14.5 48 16 C53 16.4 58 16 63 16.2 C65.5 14.8 69.5 14.8 71.2 16.6 L75.8 18.2 L71 19.4 C69 21 66 21.4 63 20.8 C58 21.4 53 22.6 48 24.6 C40 28 22 29 12 26 C9 25 7.6 22.5 8 20 Z"/>
    <path d="M48.5 21.6 C53 20.8 57.5 20.2 62.5 19.6" stroke="#1C1612" stroke-width="1.7" fill="none" stroke-linecap="round"/>
        <path d="M18 15.6 l2.4 1.2 M24 14.2 l2.4 1.2 M30 14 l2.4 1.2 M21 19 l2.4 1.2 M14 18 l2.4 1.2" stroke="#7A5A36" stroke-width="1.1" stroke-linecap="round" opacity=".7"/>
    <circle cx="68.6" cy="17" r=".85" fill="#1A120C"/>
    <g transform="translate(30 16)">{w("url(#g-wing)", near_extra)}</g>
  </g>"""


def falcon(x: float, y: float, s: float = 1.0) -> str:
    """A peregrine falcon gliding to the right, seen from below. After photographs of peregrines
    in flight: a compact, deep-chested body, long pointed wings swept back from the wrist, a
    narrow tail, finely barred pale underparts and a dark hood with a heavy moustache stripe."""
    wing = ("M10 -4 C10.5 -10 8.5 -16 5 -21 C0 -28 -6 -35 -14 -42 "
            "C-12 -35 -11 -29 -10.8 -23 C-10.8 -16 -11 -9 -9 -4 Z")
    tip = "M3 -24 C-1.5 -30 -7 -36 -14 -42 C-12 -35 -11.4 -30.5 -11 -26.5 C-6 -25.6 -1.5 -24.8 3 -24 Z"
    trail = "M-14 -42 C-12 -35 -11 -29 -10.8 -23 C-10.8 -16 -11 -9 -9 -4"
    tail = "M-11 -2.8 L-25 -3.8 C-26.6 -1.4 -26.6 1.4 -25 3.8 L-11 2.8 Z"
    body = "M-13 0 C-13 -4.4 -4 -6.4 5 -5.8 C11 -5.4 15 -4.2 16.4 -2 L16.4 2 C15 4.2 11 5.4 5 5.8 C-4 6.4 -13 4.4 -13 0 Z"

    def side(flip):
        t = ' transform="scale(1 -1)"' if flip else ""
        return (f'<g{t}><path fill="#C9C3B6" d="{wing}"/><path fill="url(#p-bars)" d="{wing}"/>'
                f'<path fill="#3B4148" d="{tip}" opacity=".85"/>'
                f'<path d="{trail}" fill="none" stroke="#3B4148" stroke-width="1.1" opacity=".7"/></g>')
    return f"""<g class="falcon-bird" transform="translate({x:.1f} {y:.1f}) scale({s})"><g transform="translate(45 26)">
    <path fill="#B9B2A4" d="{tail}"/><path fill="url(#p-bars)" d="{tail}"/>
    <path d="M-25 -3.8 C-26.6 -1.4 -26.6 1.4 -25 3.8" fill="none" stroke="#2F353B" stroke-width="1.6"/>
    {side(False)}{side(True)}
    <path fill="#E9E3D6" d="{body}"/><path fill="url(#p-bars)" d="{body}" opacity=".9"/>
    <circle cx="17.4" cy="0" r="4.6" fill="#2B3138"/>
    <ellipse cx="15.6" cy="0" rx="2.6" ry="1.5" fill="#F2EEE6"/>
    <path fill="#E3B23C" d="M21.6 -1.2 L24.2 0 L21.6 1.2 Z"/>
  </g></g>"""


def palm(x, y, h, cls="") -> str:
    w = h * 100 / 160
    return f'<use href="#palm2" x="{x - w / 2:.0f}" y="{y - h:.0f}" width="{w:.0f}" height="{h:.0f}" class="{cls}"/>'


def bush(x, y, r, fill="#6C8F48") -> str:
    return (f'<path class="bush" fill="{fill}" d="M{x - r} {y} C{x - r} {y - r * .9} {x - r * .3} {y - r * 1.2} {x} {y - r * .9} '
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
        <stop offset="0" stop-color="#090C1A"/><stop offset=".55" stop-color="#1C2133"/><stop offset="1" stop-color="#4E4044"/>
      </linearGradient>
      <radialGradient id="sun" cx=".5" cy=".5" r=".5">
        <stop offset="0" stop-color="#FFF6E4"/><stop offset=".6" stop-color="#FFE3B3" stop-opacity=".9"/><stop offset="1" stop-color="#FFE3B3" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="moon-glow" cx=".5" cy=".5" r=".5">
        <stop offset="0" stop-color="#FFF4D6" stop-opacity=".5"/><stop offset="1" stop-color="#FFF4D6" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="sky-dusk" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#3B2D63"/><stop offset=".4" stop-color="#B8526B"/><stop offset=".75" stop-color="#EE8A4C"/><stop offset="1" stop-color="#F7BE78"/>
      </linearGradient>
    </defs>
    <rect class="sky-day" width="1440" height="780" fill="url(#sky)"/>
    <rect class="sky-dusk" width="1440" height="780" fill="url(#sky-dusk)"/>
    <rect class="sky-night" width="1440" height="780" fill="url(#sky-n)"/>
    <g class="layer" data-depth="0.34">
    <g class="night-only stars" fill="#FFF8E7">{stars()}</g>
    <g class="night-only moon" transform="translate(1170 95)">
      <circle cx="100" cy="100" r="100" fill="url(#moon-glow)"/>
      <g class="moon-flip"><g class="moon-phase" transform="translate(100 100)">
        <circle r="46" fill="#FFF1CC" opacity=".09"/>
        <path class="moon-lit" fill="#FFF1CC" d="M0 -46A46 46 0 0 1 0 46A32 46 0 0 0 0 -46Z" transform="rotate(30)"/>
      </g></g>
    </g>
    <g class="day-only">
      <circle class="sun-glow" cx="1180" cy="300" r="150" fill="url(#sun)"/>
      <circle cx="1180" cy="300" r="58" fill="#FFF3DC"/>
    </g>
    </g>
    <g class="anim falcon" transform="translate(900 110)"><g class="glide">{falcon(0, 0, 1.1)}</g></g>
    <g class="anim night-only carpet-path" transform="translate(1000 300)"><g class="drift">{carpet()}</g></g>
    <g transform="translate(0 140)">
      <g class="layer" data-depth="0.24"><path class="d1" d="M0 390 C180 320 380 330 560 370 S940 290 1160 330 S1380 370 1440 350 V640 H0 Z"/></g>
      <g class="layer" data-depth="0.14">
        <path class="d2" d="M0 460 C240 390 460 430 700 450 S1100 380 1440 440 V640 H0 Z"/>
        <g class="grove">{grove}</g>{shrubs}
        <g class="anim flock-path" transform="translate(640 400)"><g class="fly">{flock}</g></g>
      </g>
      <g class="layer" data-depth="0.05">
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
    """Night-sky accent: a quiet constellation drawing. Decorative only: no labels, no tapping."""
    pos = {k: (x, y) for k, x, y, *_ in ORION}
    lines = "".join(f'<line x1="{pos[a][0]}" y1="{pos[a][1]}" x2="{pos[b][0]}" y2="{pos[b][1]}"/>' for a, b in LINES)
    glows = "".join(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{c}"/>' for _, x, y, r, c in ORION)
    return f"""<div class="orion night-only" aria-hidden="true">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
      <g stroke="#C9D6FF" stroke-width=".35" opacity=".4" vector-effect="non-scaling-stroke">{lines}</g>
      <g class="ori-glow">{glows}</g>
    </svg>
  </div>"""


JAMAL_ART = Path(__file__).parent / "site" / "art"
JAMAL_PIC = JAMAL_ART / "jamal.png"


def jamal_webp(src: Path, box=(200, 200)) -> bytes:
    """A rendered Jamal picture, made small for the page: the soft fringe left by background removal is pulled in by a
    pixel so no coloured halo shows round his ears."""
    import io
    from PIL import Image, ImageFilter
    im = Image.open(src).convert("RGBA")
    r, g, b, a = im.split()
    a = a.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(.6))
    im = Image.merge("RGBA", (r, g, b, a))
    im.thumbnail(box, Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "WEBP", quality=80, method=6)
    return buf.getvalue()


def jamal_moods() -> list[str]:
    """Moods that have their own picture: scripts/site/art/jamal-<mood>.png. The rest use the main picture and move."""
    return sorted(p.stem.split("-", 1)[1] for p in JAMAL_ART.glob("jamal-*.png"))


def mascot_pic(size_class: str, pop: bool) -> str:
    """Jamal from the rendered picture (scripts/site/art/jamal.png). Same disc and gold ring as the drawing: below the
    ring's middle he is cut to the circle, above it his head and ears lean out. He sits in a group (.mc-j) that the page
    moves for his moods (sinking into the circle, peeking, hopping, tilting); a mood with its own picture swaps it in.
    Embedded as a small WebP so the launcher shows with the page, with no extra request."""
    import base64
    href = "data:image/webp;base64," + base64.b64encode(jamal_webp(JAMAL_PIC)).decode()
    iw, ih, x, y = 240, 240, -20, -40          # square canvas (jamal_art.py), a little wider than the disc so his head clears the rim
    vb = "0 0 200 200" if pop else "-30 -40 260 260"
    return (f'<svg class="mascot {size_class}" viewBox="{vb}" overflow="visible" aria-hidden="true" focusable="false" data-moods="{",".join(jamal_moods())}"><defs>'
            '<radialGradient id="m-disc" cx=".42" cy=".32" r=".75"><stop offset="0" stop-color="#FCE6BE"/><stop offset=".6" stop-color="#EDB979"/><stop offset="1" stop-color="#C9843F"/></radialGradient>'
            '<clipPath id="m-clip-pop"><circle cx="100" cy="100" r="92"/><rect x="-80" y="-160" width="360" height="260"/></clipPath></defs>'
            '<circle cx="100" cy="100" r="92" fill="url(#m-disc)"/>'
            '<path d="M9 100A91 91 0 0 1 191 100" fill="none" stroke="#E8B65A" stroke-width="7"/>'   # top of the ring: behind his head
            f'<g clip-path="url(#m-clip-pop)"><g class="mc-j" style="transform-origin:100px 205px">'
            f'<image href="{href}" x="{x}" y="{y}" width="{iw}" height="{ih}"/></g></g>'
            '<path d="M9 100A91 91 0 0 0 191 100" fill="none" stroke="#E8B65A" stroke-width="7"/></svg>')   # bottom: in front of his chest


def mascot(size_class: str = "", full: bool = False, pop: bool = True) -> str:
    """The assistant's mascot, Jamal: a happy baby camel with golden, fluffy fur, big shiny eyes and a wide smile, wearing a
    white ghutra held by a black agal, as men wear it in the Emirates. Drawn on a 200 x 200 disc (centre 100,100).
    pop=True (the launcher): the disc and his shoulders stay inside the circle and his head leans out over its rim
    (the svg overflows its box upward). pop=False (the chat avatar): the whole drawing fits in the box.
    Ids start with m- (the page renames a second copy to m2-)."""
    if JAMAL_PIC.exists():                    # a rendered picture, when there is one, replaces the drawing
        return mascot_pic(size_class, pop and not full)
    import math
    import random
    rng = random.Random(9)

    def tufts(cx, cy, rx, ry, a0, a1, n, ln, cls="m-fur"):
        """Fur tufts along an ellipse arc, from angle a0 to a1 (degrees, 0 = right, 90 = down)."""
        d = []
        for k in range(n):
            a = math.radians(a0 + (a1 - a0) * (k + rng.uniform(.2, .8)) / n)
            x, y = cx + rx * math.cos(a), cy + ry * math.sin(a)
            nx, ny = math.cos(a), math.sin(a)
            tx, ty = -ny, nx
            l = ln * rng.uniform(.7, 1.25)
            w = ln * .55
            curl = rng.uniform(-.5, .5) * l
            d.append(f"M{x - tx * w - nx * 3:.1f} {y - ty * w - ny * 3:.1f}Q{x + nx * l * .6 + tx * curl * .5:.1f} {y + ny * l * .6 + ty * curl * .5:.1f} "
                     f"{x + nx * l + tx * curl:.1f} {y + ny * l + ty * curl:.1f}Q{x + nx * l * .3:.1f} {y + ny * l * .3:.1f} {x + tx * w - nx * 3:.1f} {y + ty * w - ny * 3:.1f}Z")
        return f'<path fill="url(#{cls})" d="{"".join(d)}"/>'

    def eye(cx, s):
        lashes = "".join(f'<path d="M{cx + s * d:.1f} {40 - (1 - abs(d) / 12) * 2.2:.1f} q{s * 2:.1f} -3 {s * 4.2:.1f} -5"/>' for d in (2, 6.5, 10.5))
        return (f'<ellipse cx="{cx}" cy="54" rx="14" ry="15.5" fill="#FFFDF8"/>'
                f'<ellipse cx="{cx}" cy="54" rx="14" ry="15.5" fill="none" stroke="#6E3F17" stroke-width="1.4" opacity=".5"/>'
                f'<circle cx="{cx - s * 2.2}" cy="56" r="10.2" fill="url(#m-iris)"/>'
                f'<circle cx="{cx - s * 2.2}" cy="57" r="5.6" fill="#120A05"/>'
                f'<ellipse cx="{cx - s * 2.2 - 3.6}" cy="51.5" rx="3.8" ry="4.4" fill="#fff"/><circle cx="{cx - s * 2.2 + 3.4}" cy="61" r="1.8" fill="#fff" opacity=".85"/>'
                f'<path d="M{cx - 15} 50 C{cx - 10} 36 {cx + 10} 36 {cx + 15} 50" fill="none" stroke="#3B220E" stroke-width="3.4" stroke-linecap="round"/>'
                f'<g fill="none" stroke="#3B220E" stroke-width="2" stroke-linecap="round">{lashes}</g>'
                f'<path d="M{cx - 12} {30 - s * 0:.0f} Q{cx} 22 {cx + 12} 29" fill="none" stroke="#7A4A1E" stroke-width="3.6" stroke-linecap="round" opacity=".75"/>')

    vb = "-22 -46 244 244" if (full or not pop) else "0 0 200 200"
    return f"""<svg class="mascot {size_class}" viewBox="{vb}" overflow="visible" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id="m-disc" cx=".42" cy=".32" r=".75"><stop offset="0" stop-color="#FCE6BE"/><stop offset=".6" stop-color="#EDB979"/><stop offset="1" stop-color="#C9843F"/></radialGradient>
      <radialGradient id="m-fur" gradientUnits="userSpaceOnUse" cx="82" cy="34" r="118"><stop offset="0" stop-color="#FFE3A1"/><stop offset=".38" stop-color="#EDB55A"/><stop offset=".72" stop-color="#C98633"/><stop offset="1" stop-color="#8F5420"/></radialGradient>
      <radialGradient id="m-muzzle" gradientUnits="userSpaceOnUse" cx="92" cy="82" r="50"><stop offset="0" stop-color="#FFF0CC"/><stop offset=".55" stop-color="#F2CF8E"/><stop offset="1" stop-color="#CF9550"/></radialGradient>
      <radialGradient id="m-iris" cx=".45" cy=".6" r=".6"><stop offset="0" stop-color="#B07A3A"/><stop offset=".5" stop-color="#6A3E17"/><stop offset="1" stop-color="#2A160A"/></radialGradient>
      <radialGradient id="m-mouth" cx=".5" cy=".35" r=".7"><stop offset="0" stop-color="#7A2A1A"/><stop offset="1" stop-color="#3E120B"/></radialGradient>
      <linearGradient id="m-cloth" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".7" stop-color="#F1EFE8"/><stop offset="1" stop-color="#D3CEC0"/></linearGradient>
      <linearGradient id="m-drape" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F6F4EE"/><stop offset="1" stop-color="#C8C2B3"/></linearGradient>
      <clipPath id="m-clip-head"><ellipse cx="100" cy="46" rx="51" ry="47"/><ellipse cx="100" cy="98" rx="40" ry="33"/></clipPath>
      <clipPath id="m-clip-pop"><circle cx="100" cy="100" r="92"/><rect x="-40" y="-80" width="280" height="180"/></clipPath>
      <filter id="m-tex" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="1.1 .5" numOctaves="2" seed="5"/><feColorMatrix values="0 0 0 0 .45  0 0 0 0 .26  0 0 0 0 .1  0 0 0 .9 -.4"/><feComposite in2="SourceGraphic" operator="in"/></filter>
      <filter id="m-soft" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.5"/></filter>
    </defs>
    <circle cx="100" cy="100" r="92" fill="url(#m-disc)"/>
    <g clip-path="url(#m-clip-pop)">
      <!-- ghutra falling behind his neck to the shoulders -->
      <path fill="url(#m-drape)" d="M38 66 C28 118 20 168 16 210 L184 210 C180 168 172 118 162 66 C154 36 130 20 100 20 C70 20 46 36 38 66 Z"/>
      <path fill="none" stroke="#BFB8A8" stroke-width="1.6" opacity=".85" d="M46 120 C42 150 40 178 40 205M154 120 C158 150 160 178 160 205M60 140 C58 166 58 186 60 205M140 140 C142 166 142 186 140 205"/>
      <!-- fluffy golden neck and chest -->
      <path fill="url(#m-fur)" d="M72 116 C74 150 68 182 62 210 L138 210 C132 182 126 150 128 116 Z"/>
      {tufts(100, 150, 30, 30, 120, 60, 10, 9)}
    </g>
    <circle cx="100" cy="100" r="91" fill="none" stroke="#E8B65A" stroke-width="7"/>
    <circle cx="100" cy="100" r="87" fill="none" stroke="#7A4A1E" stroke-width="2" opacity=".35"/>
    <g>
      <!-- fluffy ears poking out sideways -->
      <g transform="rotate(-24 50 30)"><ellipse cx="38" cy="30" rx="17" ry="10" fill="url(#m-fur)"/><ellipse cx="36" cy="30" rx="10" ry="5" fill="#8A5428" opacity=".55"/></g>
      <g transform="rotate(24 150 30)"><ellipse cx="162" cy="30" rx="17" ry="10" fill="url(#m-fur)"/><ellipse cx="164" cy="30" rx="10" ry="5" fill="#8A5428" opacity=".55"/></g>
      <!-- head: round crown, puffy cheeks, a big soft muzzle -->
      {tufts(100, 46, 50, 46, 10, 170, 22, 8)}
      <ellipse cx="100" cy="46" rx="51" ry="47" fill="url(#m-fur)"/>
      <ellipse cx="100" cy="98" rx="40" ry="33" fill="url(#m-fur)"/>
      <rect x="48" y="0" width="104" height="132" fill="#fff" filter="url(#m-tex)" opacity=".35" clip-path="url(#m-clip-head)" style="mix-blend-mode:multiply"/>
      <g clip-path="url(#m-clip-head)"><ellipse cx="148" cy="62" rx="10" ry="40" fill="#6A3A12" opacity=".25" filter="url(#m-soft)"/></g>
      <!-- muzzle with the split upper lip -->
      <path fill="url(#m-muzzle)" d="M100 74 C122 74 136 84 137 98 C138 112 124 122 100 122 C76 122 62 112 63 98 C64 84 78 74 100 74 Z"/>
      <path fill="none" stroke="#8A5428" stroke-width="3" stroke-linecap="round" d="M86 88 C83 90 83 94 87 95M114 88 C117 90 117 94 113 95"/>
      <path fill="none" stroke="#A36A35" stroke-width="2" stroke-linecap="round" d="M100 92 V101"/>
      <!-- a wide, happy open smile -->
      <path fill="url(#m-mouth)" d="M76 102 C86 106 114 106 124 102 C122 120 112 132 100 132 C88 132 78 120 76 102 Z"/>
      <path fill="#E5847A" d="M86 122 C92 115 108 115 114 122 C110 130 90 130 86 122 Z"/>
      <path fill="#FFF8EE" d="M80 103.5 C90 107 110 107 120 103.5 L119 107 C108 110 92 110 81 107 Z"/>
      <path fill="none" stroke="#6E3A17" stroke-width="2.4" stroke-linecap="round" d="M74 101 C86 106 114 106 126 101"/>
      <ellipse cx="66" cy="84" rx="9" ry="6" fill="#F08A6E" opacity=".35"/><ellipse cx="134" cy="84" rx="9" ry="6" fill="#F08A6E" opacity=".35"/>
      {eye(78, -1)}{eye(122, 1)}
      <!-- ghutra over the crown -->
      <path fill="url(#m-cloth)" d="M42 40 C34 4 60 -28 100 -28 C140 -28 166 4 158 40 C150 26 140 18 126 15 C116 13 108 13 100 13 C92 13 84 13 74 15 C60 18 50 26 42 40 Z"/>
      <path fill="none" stroke="#D0C9BA" stroke-width="1.7" stroke-linecap="round" d="M66 -16 C72 -6 78 4 80 13M134 -16 C128 -6 122 4 120 13M100 -26 C99 -20 99 -16 100 -12M48 18 C52 26 54 32 52 40M152 18 C148 26 146 32 148 40"/>
      <path fill="#E9B865" opacity=".55" d="M76 14 C84 22 92 24 100 20 C108 24 116 22 124 14 C116 12 84 12 76 14 Z"/>
      <!-- agal: two black cords round the head -->
      <path fill="none" stroke="#141414" stroke-width="7" stroke-linecap="round" d="M48 4 C64 -16 136 -16 152 4"/>
      <path fill="none" stroke="#141414" stroke-width="6" stroke-linecap="round" d="M50 14 C68 -5 132 -5 150 14"/>
      <path fill="none" stroke="#5A5A5A" stroke-width="1.6" stroke-linecap="round" opacity=".8" d="M58 -3 C76 -14 124 -14 142 -3"/>
    </g>
  </svg>"""


def art_defs() -> str:
    """Gradients and the two-tone palm, defined once per page (in the hidden defs block)."""
    return f"<defs>{DEFS}</defs>{PALM2}"


def ridge() -> str:
    """Dune-ridge silhouette used as the horizon between acts. Language-free, fill from CSS (currentColor)."""
    return ('<svg class="ridge" viewBox="0 0 1440 90" preserveAspectRatio="none" aria-hidden="true" focusable="false">'
            '<path class="r-far" d="M0 62 C120 30 220 28 330 52 C450 78 520 40 660 30 C800 20 880 58 1010 60 C1140 62 1260 26 1440 48 L1440 90 L0 90Z"/>'
            '<path class="r-near" d="M0 74 C140 52 250 56 380 70 C520 86 600 58 740 52 C880 46 990 78 1130 74 C1260 70 1350 54 1440 64 L1440 90 L0 90Z"/>'
            '</svg>')
