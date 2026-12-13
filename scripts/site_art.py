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
      <mask id="crescent"><rect width="200" height="200" fill="#fff"/><circle cx="118" cy="88" r="44" fill="#000"/></mask>
    </defs>
    <rect class="sky-day" width="1440" height="780" fill="url(#sky)"/>
    <rect class="sky-night" width="1440" height="780" fill="url(#sky-n)"/>
    <g class="layer" data-depth="0.34">
    <g class="night-only stars" fill="#FFF8E7">{stars()}</g>
    <g class="night-only moon" transform="translate(1170 95)">
      <circle cx="100" cy="100" r="100" fill="url(#moon-glow)"/>
      <circle cx="100" cy="100" r="46" fill="#FFF1CC" mask="url(#crescent)" transform="translate(0 0)"/>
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
    <span class="ori-name" aria-hidden="true">{{{{orion.name}}}}</span>
    <p class="ori-tip" id="ori-tip" role="status" hidden></p>
  </div>"""


def mascot(size_class: str = "", full: bool = False) -> str:
    """The assistant's mascot: a camel in aviator sunglasses, head and shoulders, drawn as a
    glossy, dimensional illustration: one key light from the upper left, soft shadow and a
    rim light on the right, fur texture, a desert reflected in the lenses. A design preview."""
    head = ("M128 38 C150 38 170 50 176 72 C182 92 180 108 172 124 C166 136 166 146 170 160 "
            "C176 182 166 204 128 206 C90 204 80 182 86 160 C90 146 90 136 84 124 C76 108 74 92 80 72 C86 50 106 38 128 38 Z")
    lens_l = "M83 86 C83 78 91 75 105 75 C119 75 126 79 125 88 C124 103 115 113 103 113 C91 113 83 101 83 86 Z"
    lens_r = "M173 86 C173 78 165 75 151 75 C137 75 130 79 131 88 C132 103 141 113 153 113 C165 113 173 101 173 86 Z"
    def lens(d, side):
        return (f'<path d="{d}" fill="url(#m-lens)"/>'
                f'<g clip-path="url(#m-clip-{side})">'
                f'<path d="M70 104 C86 96 100 100 112 96 C126 92 140 98 186 94 L186 120 L70 120 Z" fill="#8A4A24" opacity=".75"/>'
                f'<circle cx="{118 if side == "l" else 164}" cy="95" r="3.2" fill="#FFE2A6" opacity=".9"/>'
                f'<path d="M{88 if side == "l" else 136} 92 L{104 if side == "l" else 152} 76 L{112 if side == "l" else 160} 76 L{94 if side == "l" else 142} 96 Z" fill="#fff" opacity=".55"/>'
                f'<path d="M{97 if side == "l" else 145} 100 L{116 if side == "l" else 164} 80 L{119 if side == "l" else 167} 81 L{100 if side == "l" else 148} 102 Z" fill="#fff" opacity=".3"/>'
                f'</g><path d="{d}" fill="none" stroke="url(#m-gold)" stroke-width="3"/>')
    # The page shows Jamal small (launcher, chat avatar): crop to the head so the face reads.
    return f"""<svg class="mascot {size_class}" viewBox="{'0 0 240 240' if full else '34 16 190 190'}" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id="m-head" cx=".38" cy=".26" r=".85">
        <stop offset="0" stop-color="#F6D3A0"/><stop offset=".38" stop-color="#DDA569"/><stop offset=".75" stop-color="#B57841"/><stop offset="1" stop-color="#8C5428"/>
      </radialGradient>
      <radialGradient id="m-muzzle" cx=".42" cy=".3" r=".8">
        <stop offset="0" stop-color="#FCE8C8"/><stop offset=".55" stop-color="#E9C08C"/><stop offset="1" stop-color="#B98451"/>
      </radialGradient>
      <linearGradient id="m-neck" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#C88C52"/><stop offset=".6" stop-color="#A86E3B"/><stop offset="1" stop-color="#7C4A24"/>
      </linearGradient>
      <linearGradient id="m-tuft" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#C98A4C"/><stop offset="1" stop-color="#7A4422"/>
      </linearGradient>
      <linearGradient id="m-lens" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#121A33"/><stop offset=".5" stop-color="#34355A"/><stop offset=".78" stop-color="#B8693A"/><stop offset="1" stop-color="#F0A85E"/>
      </linearGradient>
      <linearGradient id="m-gold" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#FBE6A8"/><stop offset=".45" stop-color="#C9962F"/><stop offset="1" stop-color="#6E4A0E"/>
      </linearGradient>
      <linearGradient id="m-scarf" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#3E8A4B"/><stop offset="1" stop-color="#1B4325"/>
      </linearGradient>
      <pattern id="m-check" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(12)">
        <path d="M0 4h8M4 0v8" stroke="#E9F3DF" stroke-width="1.1" opacity=".35"/>
      </pattern>
      <clipPath id="m-clip-head"><path d="{head}"/></clipPath>
      <clipPath id="m-clip-l"><path d="{lens_l}"/></clipPath>
      <clipPath id="m-clip-r"><path d="{lens_r}"/></clipPath>
      <filter id="m-blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7"/></filter>
      <filter id="m-blur2" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.5"/></filter>
      <filter id="m-fur" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency=".9 .25" numOctaves="2" seed="7"/>
        <feColorMatrix values="0 0 0 0 .35  0 0 0 0 .2  0 0 0 0 .08  0 0 0 .9 -.32"/>
      </filter>
    </defs>
    <ellipse cx="128" cy="234" rx="74" ry="7" fill="#3B2412" opacity=".2"/>
    <!-- neck and scarf -->
    <path fill="url(#m-neck)" d="M92 240 C94 214 100 198 106 184 L150 184 C156 198 162 214 164 240 Z"/>
    <ellipse cx="128" cy="206" rx="40" ry="9" fill="#4A2810" opacity=".45" filter="url(#m-blur2)"/>
    <path fill="url(#m-scarf)" d="M84 224 C102 210 154 210 172 224 L174 240 L82 240 Z"/>
    <path fill="url(#m-check)" d="M84 224 C102 210 154 210 172 224 L174 240 L82 240 Z"/>
    <path fill="none" stroke="#7FC08A" stroke-width="1.6" opacity=".7" d="M88 222 C106 211 150 211 168 222"/>
    <path fill="url(#m-scarf)" d="M150 222 C160 228 166 236 164 240 L150 240 C152 234 150 228 146 224 Z"/>
    <!-- ears -->
    <path fill="#A86C3A" d="M90 66 C76 62 64 50 66 40 C77 39 90 47 96 58 Z"/>
    <path fill="#E7B987" d="M88 61 C79 57 72 50 72 45 C79 46 87 51 91 57 Z"/>
    <path fill="#8E5A2E" d="M166 66 C180 62 192 50 190 40 C179 39 166 47 160 58 Z"/>
    <path fill="#D9A673" d="M168 61 C177 57 184 50 184 45 C177 46 169 51 165 57 Z"/>
    <!-- head: base, fur, light and shadow, all clipped to the head -->
    <path fill="url(#m-head)" d="{head}"/>
    <g clip-path="url(#m-clip-head)">
      <rect x="70" y="30" width="120" height="180" filter="url(#m-fur)" opacity=".55"/>
      <ellipse cx="192" cy="132" rx="34" ry="96" fill="#5E3014" opacity=".42" filter="url(#m-blur)"/>
      <ellipse cx="102" cy="66" rx="26" ry="16" fill="#FFF3DD" opacity=".6" filter="url(#m-blur)"/>
      <ellipse cx="128" cy="120" rx="52" ry="10" fill="#5A2F12" opacity=".38" filter="url(#m-blur)"/>
      <!-- muzzle -->
      <path fill="url(#m-muzzle)" d="M96 150 C104 136 152 136 160 150 C172 168 168 200 128 204 C88 200 84 168 96 150 Z"/>
      <ellipse cx="116" cy="152" rx="16" ry="6" fill="#FFF8EC" opacity=".7" filter="url(#m-blur2)"/>
      <ellipse cx="160" cy="180" rx="14" ry="26" fill="#6B3A18" opacity=".3" filter="url(#m-blur)"/>
    </g>
    <path fill="none" stroke="#FFE6C2" stroke-width="2.2" stroke-linecap="round" opacity=".75" d="M175 80 C179 96 177 110 170 124 M168 158 C173 172 171 186 162 196"/>
    <!-- forelock -->
    <path fill="url(#m-tuft)" d="M100 52 C95 34 110 24 122 30 C126 17 145 17 149 30 C161 23 172 36 163 49 C150 41 113 42 100 52 Z"/>
    <path fill="none" stroke="#EAB67A" stroke-width="1.5" stroke-linecap="round" opacity=".85" d="M108 40 C112 33 118 31 122 33 M131 27 C137 23 143 24 146 29 M153 35 C157 33 161 35 162 40"/>
    <!-- nostrils, split lip, mouth -->
    <path fill="#3A1D0B" d="M104 163 C105 156 111 150 118 150 C117 155 111 161 104 163 Z"/>
    <path fill="#3A1D0B" d="M152 163 C151 156 145 150 138 150 C139 155 145 161 152 163 Z"/>
    <path fill="none" stroke="#FFF2DC" stroke-width="1.3" stroke-linecap="round" opacity=".75" d="M106 166 C110 163 114 160 117 156 M150 166 C146 163 142 160 139 156"/>
    <path fill="none" stroke="#6A3A1C" stroke-width="2.2" stroke-linecap="round" d="M128 172 L128 186"/>
    <path fill="#B0705A" d="M110 192 C118 202 138 202 146 192 C138 197 118 197 110 192 Z"/>
    <path fill="none" stroke="#5A3018" stroke-width="2.6" stroke-linecap="round" d="M102 184 C110 194 122 195 128 187 C134 195 146 194 154 184"/>
    <path fill="none" stroke="#5A3018" stroke-width="2" stroke-linecap="round" d="M100 181 l3 4 M156 181 l-3 4"/>
    <!-- sunglasses: shadow on the face, arms, gold aviator frame, lenses reflecting dunes and the sun -->
    <path d="M86 112 C96 120 116 120 126 110 M130 110 C140 120 160 120 170 112" fill="none" stroke="#4A2410" stroke-width="5" opacity=".35" filter="url(#m-blur2)"/>
    <path fill="none" stroke="url(#m-gold)" stroke-width="3" stroke-linecap="round" d="M83 84 L74 78 M173 84 L182 78"/>
    {lens("M83 86 C83 78 91 75 105 75 C119 75 126 79 125 88 C124 103 115 113 103 113 C91 113 83 101 83 86 Z", "l")}
    {lens("M173 86 C173 78 165 75 151 75 C137 75 130 79 131 88 C132 103 141 113 153 113 C165 113 173 101 173 86 Z", "r")}
    <path fill="none" stroke="url(#m-gold)" stroke-width="3" stroke-linecap="round" d="M125 85 C127 81 129 81 131 85 M108 75 C120 70 136 70 148 75"/>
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
