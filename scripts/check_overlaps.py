"""Does any text get covered, cut off or pushed off the screen, at ANY window width? Not only at the usual phone and laptop sizes.

    python scripts/check_overlaps.py [--langs en ar] [--pages home use] [--step 40]      (needs Google Chrome and a built site)

Every page is opened once per language and slowly made wider, from 320 to 1920 px, at normal and 130 % text size. At each width
the words on the page are compared with each other: two pieces of text, or text and a button, must never share the same spot.
"""
from __future__ import annotations

import argparse
import sys

from playwright.sync_api import sync_playwright
from usability_test import serve

LANGS = {"en": "", "hi": "hi/", "ar": "ar/", "ur": "ur/"}
PAGES = {"home": "", "use": "use/", "how": "how/", "mvp": "mvp/", "community": "community/", "growth": "growth/", "dashboard": "dashboard/", "farm": "dashboard/#f3284+f3349+f3238", "partners": "partners/", "sources": "sources/"}
# Pictures with words drawn over them on purpose, and the chat phones, which scroll inside themselves.
SKIP = "svg, canvas, .sr-only, [aria-hidden='true'], .phone, .st-chat, .maplibregl-map, .ms-stage, .jr-stage, .anim-stage, #fw-map, .gl-pop, .wa-chat, .su"
JS = """(skip) => {
  const items = [], W = document.documentElement.clientWidth, out = [];
  const bar = document.querySelector('.topbar');
  for (const e of document.querySelectorAll('body *')) {
    if (e.closest(skip) || !e.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true })) continue;
    const s = getComputedStyle(e);
    if (s.clipPath !== 'none' && e.offsetWidth <= 1) continue;
    const control = e.matches('a.btn, button, summary, select, input:not([type=hidden]), .card > h3');
    const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
    if (!control && !own.length) continue;
    // what can really be seen: the words' own boxes, cut by every parent that hides its overflow
    let cut = { l: -1e9, r: 1e9, t: -1e9, b: 1e9 }, fixed = false, scrolls = false;
    for (let p = e; p && p !== document.body; p = p.parentElement) {
      const q = getComputedStyle(p); if (q.position === 'fixed' || q.position === 'sticky') fixed = fixed || p;
      if (q.overflowX !== 'visible') { const r = p.getBoundingClientRect(); cut = { l: Math.max(cut.l, r.left), r: Math.min(cut.r, r.right), t: Math.max(cut.t, r.top), b: Math.min(cut.b, r.bottom) }; if (q.overflowX !== 'hidden' && q.overflowX !== 'clip') scrolls = true; }
    }
    const boxes = control ? [e.getBoundingClientRect()] : own.flatMap((n) => { const g = document.createRange(); g.selectNodeContents(n); return [...g.getClientRects()]; });
    for (const r of boxes) {
      const b = { l: Math.max(r.left, cut.l), r: Math.min(r.right, cut.r), t: Math.max(r.top, cut.t) , b: Math.min(r.bottom, cut.b) };
      if (b.r - b.l < 3 || b.b - b.t < 3) continue;
      const name = (e.id ? '#' + e.id : e.tagName.toLowerCase() + '.' + (e.className.toString().split(' ')[0] || '')) + ' "' + e.textContent.trim().slice(0, 24) + '"';
      if (!scrolls && (r.left < -2 || r.right > W + 2)) out.push('off screen: ' + name);
      if (!scrolls && e.tagName !== 'INPUT' && (r.right - cut.r > 3 || cut.l - r.left > 3)) out.push('cut off: ' + name);
      const h = b.b - b.t, pad = control ? 0 : h * 0.2;      // line boxes are taller than the letters
      items.push({ e, name, fixed, l: b.l, r: b.r, t: b.t + pad, b: b.b - pad });
    }
  }
  items.sort((a, b) => a.t - b.t);
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length && items[j].t < items[i].b - 3; j++) {
    const a = items[i], b = items[j];
    if (a.e === b.e || a.e.contains(b.e) || b.e.contains(a.e) || a.fixed !== b.fixed) continue;      // the header may pass over the page
    if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 3 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 3) out.push('overlap: ' + a.name + ' and ' + b.name);
  }
  if (document.documentElement.scrollWidth > W + 1) out.push('the page scrolls sideways');
  return [...new Set(out)];
}"""


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--langs", nargs="+", default=list(LANGS))
    ap.add_argument("--pages", nargs="+", default=list(PAGES))
    ap.add_argument("--step", type=int, default=40)
    a = ap.parse_args()
    base, httpd = serve()
    widths = sorted({*range(320, 1120, a.step), 375, 390, 412, 601, 719, 721, 1023, 1025, 1200, 1280, 1366, 1440, 1499, 1501, 1600, 1920})
    bad = looked = 0
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome", args=["--disable-3d-apis"])
        for lang in a.langs:
            for page in a.pages:
                pg = b.new_page(viewport={"width": 1200, "height": 800}, reduced_motion="reduce")
                pg.goto(base + LANGS[lang] + PAGES[page])
                pg.wait_for_timeout(2500)
                found: dict[str, list[int]] = {}
                for zoom in (100, 130):
                    pg.evaluate(f"document.documentElement.style.fontSize='{zoom}%'")
                    for w in widths:
                        pg.set_viewport_size({"width": w, "height": 800})
                        pg.wait_for_timeout(60)
                        looked += 1
                        for x in pg.evaluate(JS, SKIP):
                            found.setdefault(f"{x} (text {zoom} %)", []).append(w)
                for x, ws in found.items():
                    bad += 1
                    print(f"{lang} {page}: {x}  at {ws[0]}" + (f" to {ws[-1]} px, {len(ws)} widths" if len(ws) > 1 else " px"), flush=True)
                pg.close()
        b.close()
    httpd.shutdown()
    print(f"{looked} layouts checked, {bad} problem(s)")
    return int(bool(bad))


if __name__ == "__main__":
    sys.exit(main())
