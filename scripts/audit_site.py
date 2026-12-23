"""Website audit: layout, motion, links, contrast and tap targets, in every language.

Runs the built site (site/) in Chrome through Playwright: every page (home and the doors), in 4 languages,
in the light and the night theme, at several screen sizes. Fails (exit code 1) when any of these is true:

  * the problem animation card (#anim, title through controls), the map card (#lm) or the WhatsApp demo
    (#wa-demo) is taller than the screen area below the sticky header (on the pages that have them);
  * the page scrolls sideways;
  * the browser logs a console error or a page error, or a same-site file fails to load;
  * a link to a part of a page (#..., on this page or another one) points at an id that does not exist;
  * a heading or paragraph is still faded (opacity below 1) 400 ms after it is on screen;
  * text contrast is below WCAG AA (4.5:1, or 3:1 for large text);
  * a button, control or menu link is smaller than 44 x 44 px;
  * an external link does not answer 200;
  * an animated or playable section (the 3D journey, the problem animation, the WhatsApp demo) has no
    audio description at its start: a transcript, and a player with a name whose audio file loads.

It also saves a screenshot of the top of each page to docs/screenshots/ (phone 390x844 and laptop 1366x768,
light theme; --shots-all for every viewport and both themes).

Usage:
    pip install -e ".[dev]"        # installs playwright; Google Chrome must be installed
    python scripts/build_site.py
    python scripts/audit_site.py                 # serves site/ itself on a free port
    python scripts/audit_site.py --base https://vegamorningstar.github.io/liwa-palm-advisor/
    python scripts/audit_site.py --no-external --no-shots --langs en ar --viewports 390x844 --pages home proof --themes night
"""
from __future__ import annotations

import argparse
import base64
import functools
import http.server
import socketserver
import sys
import threading
import urllib.error
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
SHOTS = ROOT / "docs" / "screenshots"
LANGS = {"en": "", "hi": "hi/", "ar": "ar/", "ur": "ur/"}
PAGES = {"home": "", "use": "use/", "how": "how/", "mvp": "mvp/", "dashboard": "dashboard/", "signin": "signin/", "community": "community/", "growth": "growth/",
         "partners": "partners/", "sources": "sources/"}
THEMES = ["day", "night"]
VIEWPORTS = ["360x640", "390x844", "768x1024", "1366x768", "1920x1080"]
SHOT_VIEWPORTS = {"390x844", "1366x768"}
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"

# In-page checks. Each returns a list of problem strings.
JS_FIT = """() => {
  const out = [];
  const hdr = document.querySelector('.topbar').getBoundingClientRect().height;
  const room = innerHeight - hdr;
  let animH = 0, waH = 0;
  const anim = document.querySelector('#anim');
  if (anim) {
    const head = anim.querySelector('.anim-head').getBoundingClientRect();
    const ctrl = anim.querySelector('.anim-ctrl').getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(anim).paddingTop);
    animH = Math.max(ctrl.bottom, ...[...anim.children].filter(c => !c.matches('figcaption'))
                   .map(c => c.getBoundingClientRect().bottom)) - head.top + 2 * pad;
    if (animH > room + 1) out.push(`#anim title-to-controls is ${Math.round(animH)}px, room below header ${Math.round(room)}px`);
  }
  const lm = document.querySelector('#lm');
  if (lm) {
    const lp = parseFloat(getComputedStyle(lm).paddingTop) + parseFloat(getComputedStyle(lm).paddingBottom);
    const lmH = Math.max(lm.querySelector('.lm-side').getBoundingClientRect().bottom, lm.querySelector('.lm-canvas').getBoundingClientRect().bottom)
                - lm.querySelector('.lm-head').getBoundingClientRect().top + lp;
    if (lmH > room + 1) out.push(`#lm title-to-details is ${Math.round(lmH)}px, room below header ${Math.round(room)}px`);
  }
  const wa = document.querySelector('#wa-demo');
  if (wa) { waH = wa.getBoundingClientRect().height; if (waH > room + 1) out.push(`#wa-demo is ${Math.round(waH)}px, room below header ${Math.round(room)}px`); }
  return { out, animH: Math.round(animH), waH: Math.round(waH), room: Math.round(room) };
}"""

JS_STATIC = """() => {
  const out = [];
  const de = document.documentElement;
  if (de.scrollWidth > de.clientWidth + 1) {
    const wide = [...document.querySelectorAll('body *')].filter(e => {
      const r = e.getBoundingClientRect(); return r.width && (r.right > de.clientWidth + 1 || r.left < -1);
    }).slice(0, 3).map(e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + '.' + [...e.classList].join('.'));
    out.push(`horizontal overflow: page is ${de.scrollWidth}px wide in a ${de.clientWidth}px window (${wide.join(', ')})`);
  }
  const deep = [];
  for (const a of document.querySelectorAll('a[href*="#"]')) {
    const u = new URL(a.href);
    const id = decodeURIComponent(u.hash.slice(1));
    if (!id || id === 'with') continue;
    if (u.origin !== location.origin) continue;
    if (u.pathname === location.pathname) { if (!document.getElementById(id)) out.push(`broken anchor: #${id}`); }
    else deep.push(u.pathname + '#' + id);
  }
  return { out, deep };
}"""

# Effective opacity of every visible heading and paragraph on screen.
JS_FADED = """() => {
  const out = [];
  for (const el of document.querySelectorAll('h1,h2,h3,h4,h5,h6,p')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.bottom <= 0 || r.top >= innerHeight) continue;
    if (!el.textContent.trim()) continue;
    if (el.closest('#anim .anim-stage, #anim figcaption, .anim-cap')) continue;  // the animation's captions cross-fade on purpose
    let o = 1;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) o *= parseFloat(getComputedStyle(n).opacity);
    if (o < 0.99) out.push(`${el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 40)}" opacity ${o.toFixed(2)}`);
  }
  return out;
}"""

# WCAG AA contrast of visible text against its effective background colour.
# Text over an image or gradient is checked against the nearest solid colour behind it
# only when that colour is opaque; otherwise it is skipped (counted, not failed).
JS_CONTRAST = """() => {
  // rgb()/rgba(), or color(srgb r g b / a) with 0..1 channels (what color-mix() computes to)
  const parse = (c) => { const m = c.match(/[\\d.]+/g); if (!m) return null; let [r, g, b, a = 1] = m.map(Number);
    if (c.startsWith('color(')) { r *= 255; g *= 255; b *= 255; } return { r, g, b, a }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const blend = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const out = []; let skipped = 0; const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.textContent.trim()) continue;
    const el = t.parentElement;
    if (!el || seen.has(el) || el.closest('svg,noscript,script,style,[aria-hidden="true"]')) continue;
    seen.add(el);
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || !el.getClientRects().length) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    if (el.closest('.sr-only') || (r.width <= 1 && r.height <= 1)) continue;
    if (el.closest('.hero-copy') && !el.closest('.hero-stat, .hero-badge, .btn, .ios-hint')) continue;  // checked by JS_HERO
    let fg = parse(cs.color);
    // Collect background layers up the tree until an opaque colour.
    // A gradient background counts as each of its colours; the worst one is used.
    const layers = []; let stops = null;
    for (let n = el; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      const bg = parse(s.backgroundColor);
      if (bg && bg.a > 0) { layers.push(bg); if (bg.a >= 1) break; }
      if (s.backgroundImage !== 'none') {
        if (/url\\(/.test(s.backgroundImage) || !/gradient/.test(s.backgroundImage)) { stops = 'skip'; break; }
        stops = (s.backgroundImage.match(/rgba?\\([^)]*\\)/g) || []).map(parse);
        break;
      }
    }
    if (stops === 'skip') { skipped++; continue; }
    const bases = stops && stops.length ? stops.map(c => blend(c, { r: 255, g: 255, b: 255, a: 1 })) : [{ r: 255, g: 255, b: 255, a: 1 }];
    let ratio = Infinity, bg = null;
    for (const base of bases) {
      let b = base;
      for (let i = layers.length - 1; i >= 0; i--) b = blend(layers[i], b);
      const f = fg.a < 1 ? blend(fg, b) : fg;
      const L1 = lum(f), L2 = lum(b);
      const r = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      if (r < ratio) { ratio = r; bg = b; }
    }
    const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight) >= 700;
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    if (ratio < need - 0.01) out.push(`contrast ${ratio.toFixed(2)} < ${need}: ${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${t.textContent.trim().slice(0, 30)}" (${cs.color} on rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)}))`);
  }
  return { out, skipped };
}"""

# Buttons, controls and menu links must be at least 44 x 44 px.
# Links inside running text (display: inline) are exempt, as in WCAG 2.5.5.
JS_TARGETS = """() => {
  const out = [];
  const sel = 'button, summary, select, input:not([type=hidden]):not([type=radio]):not([type=checkbox]), label:has(input), a';
  for (const el of document.querySelectorAll(sel)) {
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || !el.getClientRects().length) continue;
    if (el.closest('[aria-hidden="true"], .wa-quick, .skip')) continue;
    if (el.tagName === 'A' && cs.display === 'inline') continue;
    if (el.matches('.gl-term')) continue;  // a glossary word inside a sentence: inline, exempt as in WCAG 2.5.8
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const w = el.tagName === 'INPUT' && el.type === 'range' ? 44 : r.width;
    if (r.height < 43.5 || w < 43.5) out.push(`tap target ${Math.round(r.width)}x${Math.round(r.height)}: ${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${(el.textContent || el.value || '').trim().slice(0, 30)}"`);
  }
  return out;
}"""

# Hero text sits on the illustrated sky and dunes, not on a CSS background. The text is
# made transparent, the screen is captured, and every pixel behind each text element is
# compared with the text colour; the worst pixel counts.
JS_HERO = """async (png) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const lum = (r, gg, b) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(gg) + 0.0722 * f(b); };
  const out = [];
  for (const el of document.querySelectorAll('.hero-copy [data-audit-color]')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.bottom <= 0 || r.top >= innerHeight) continue;
    const [fr, fg, fb] = el.dataset.auditColor.match(/[\\d.]+/g).map(Number);
    const Lf = lum(fr, fg, fb);
    const x0 = Math.max(0, Math.floor(r.left)), y0 = Math.max(0, Math.floor(r.top));
    const w = Math.min(c.width - x0, Math.ceil(r.width)), h = Math.min(c.height - y0, Math.ceil(r.height));
    const d = g.getImageData(x0, y0, w, h).data;
    let worst = Infinity;
    for (let i = 0; i < d.length; i += 4 * 3) {
      const Lb = lum(d[i], d[i + 1], d[i + 2]);
      worst = Math.min(worst, (Math.max(Lf, Lb) + 0.05) / (Math.min(Lf, Lb) + 0.05));
    }
    const cs = getComputedStyle(el), size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight) >= 700;
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    if (worst < need - 0.01) out.push(`hero contrast ${worst.toFixed(2)} < ${need}: ${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${el.textContent.trim().slice(0, 30)}"`);
  }
  return out;
}"""

JS_HERO_PREP = """(on) => {
  const ownBg = (e) => { for (let n = e; n && !n.matches('.hero-copy'); n = n.parentElement) {
    const s = getComputedStyle(n); if (s.backgroundImage !== 'none' || !/rgba\\(0, 0, 0, 0\\)|transparent/.test(s.backgroundColor)) return true; } return false; };
  const els = [...document.querySelectorAll('.hero-copy *')].filter(e =>
    [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && e.getClientRects().length && !e.closest('[hidden]')
    && !ownBg(e));
  for (const e of els) {
    if (on) { e.dataset.auditColor = getComputedStyle(e).color; e.style.setProperty('color', 'transparent', 'important'); }
    else { e.style.removeProperty('color'); }
  }
  document.documentElement.classList.toggle('audit-no-shadow', on);
}"""

JS_EXTERNAL = """() => [...document.querySelectorAll('a[href^="http"]')].map(a => a.href)
  .filter(h => !h.startsWith(location.origin))"""


def serve() -> tuple[str, socketserver.TCPServer]:
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):  # no line per request
            pass
    handler = functools.partial(Quiet, directory=str(SITE))
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{httpd.server_address[1]}/", httpd


def scroll_to(page, selector: str) -> None:
    """Put the element's top just below the sticky header, without smooth scrolling."""
    page.evaluate(
        """(s) => { const e = document.querySelector(s);
          const h = document.querySelector('.topbar').getBoundingClientRect().height;
          window.scrollTo({ top: s === 'body' ? 0 : scrollY + e.getBoundingClientRect().top - h - 8, behavior: 'instant' }); }""",
        selector,
    )


REAL_GPU = "try { localStorage.setItem('gpu-check', 'off') } catch (e) {}"   # the test browser draws WebGL with the processor: test the 3D path all the same


def check_page(browser, base: str, lang: str, page_id: str, theme: str, vp: str, shots: bool,
               externals: set[str], deep: set[str]) -> list[str]:
    w, h = map(int, vp.split("x"))
    ctx = browser.new_context(viewport={"width": w, "height": h}, reduced_motion="no-preference",
                              device_scale_factor=1, is_mobile=w < 700, has_touch=w < 700)
    ctx.add_init_script(f"localStorage.setItem('theme', '{theme}')")
    ctx.add_init_script(REAL_GPU)
    page = ctx.new_page()
    problems: list[str] = []
    page.on("console", lambda m: (m.type == "error" or "Offline copy not set up" in m.text)
            and problems.append(f"console {m.type}: {m.text[:160]}"))
    page.on("pageerror", lambda e: problems.append(f"page error: {e}"))
    origin = base.split("/")[2]

    def on_response(r):
        if origin in r.url and r.status >= 400:
            problems.append(f"HTTP {r.status}: {r.url}")
    page.on("response", on_response)

    page.goto(base + LANGS[lang] + PAGES[page_id], wait_until="networkidle")
    page.add_style_tag(content="html { scroll-behavior: auto !important; }")
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(400)

    st = page.evaluate(JS_STATIC)
    problems += st["out"]
    deep.update(st["deep"])

    # Fit-to-screen: measure with each card at the top of the visible area.
    if page.query_selector("#anim"):
        scroll_to(page, "#anim")
        page.wait_for_timeout(300)
    fit = page.evaluate(JS_FIT)
    problems += fit["out"]

    # Faded text: walk the page one screen at a time; 400 ms after each step every
    # heading and paragraph on screen must be fully opaque.
    total = page.evaluate("document.documentElement.scrollHeight")
    y = 0
    faded: set[str] = set()
    while y < total:
        page.evaluate(f"window.scrollTo({{top: {y}, behavior: 'instant'}})")
        page.wait_for_timeout(400)
        faded.update(page.evaluate(JS_FADED))
        y += int(h * 0.8)
    problems += [f"faded after 400 ms: {f}" for f in sorted(faded)]

    # Hero contrast against the real pixels behind the text.
    page.evaluate("window.scrollTo({top: 0, behavior: 'instant'})")
    page.wait_for_timeout(300)
    page.evaluate(JS_HERO_PREP, True)
    png = base64.b64encode(page.screenshot()).decode()
    problems += page.evaluate(JS_HERO, png)
    page.evaluate(JS_HERO_PREP, False)

    # Contrast and tap targets: once the page has settled (everything revealed).
    page.wait_for_timeout(300)
    con = page.evaluate(JS_CONTRAST)
    problems += sorted(set(con["out"]))
    problems += sorted(set(page.evaluate(JS_TARGETS)))

    externals.update(page.evaluate(JS_EXTERNAL))
    problems += audio_descriptions(page)

    if shots:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.evaluate("window.scrollTo({top: 0, behavior: 'instant'})")
        page.wait_for_timeout(700)
        page.screenshot(path=str(SHOTS / f"{lang}-{page_id}-{theme}-{vp}.jpg"), type="jpeg", quality=72)

    print(f"  {lang:2} {page_id:8} {theme:5} {vp:9}  anim {fit['animH']:4}px  wa-demo {fit['waH']:4}px  room {fit['room']:4}px  "
          f"contrast-skipped {con['skipped']:3}  {'OK' if not problems else f'{len(problems)} problem(s)'}")
    ctx.close()
    return problems


# Each animated or playable section starts with its audio description (scripts/audio_desc.py).
AD_SECTIONS = {"#journey": "#ad-jr", "#anim": "#ad-anim", "#wa-demo": "#ad-bot"}
JS_AD = """async (pairs) => {
  const out = [];
  for (const [sec, ad] of pairs) {
    if (!document.querySelector(sec)) continue;
    const el = document.querySelector(ad);
    if (!el) { out.push(`audio description missing for ${sec}`); continue; }
    if (!el.querySelector('.ad-tx p')) out.push(`${ad}: no transcript`);
    const a = el.querySelector('audio');
    if (!a) { out.push(`${ad}: transcript only, no audio (run scripts/audio_desc.py)`); continue; }
    const name = a.getAttribute('aria-labelledby') && document.getElementById(a.getAttribute('aria-labelledby'));
    if (!name || !name.textContent.trim()) out.push(`${ad}: audio player has no name`);
    const r = await fetch(a.currentSrc || a.src, { method: 'HEAD' }).catch(() => null);
    if (!r || !r.ok) out.push(`${ad}: audio file does not load`);
  }
  return out;
}"""


def audio_descriptions(page) -> list[str]:
    return page.evaluate(JS_AD, list(AD_SECTIONS.items()))


def check_offline(browser, base: str) -> list[str]:
    """The offline copy: the service worker registers and takes over the page; after one
    online visit per language, every home page and a never-visited door page open offline."""
    ctx = browser.new_context(viewport={"width": 390, "height": 844})
    page = ctx.new_page()
    problems: list[str] = []
    page.on("console", lambda m: (m.type == "error" or "Offline copy not set up" in m.text)
            and problems.append(f"console {m.type}: {m.text[:160]}"))
    page.goto(base, wait_until="load")
    try:
        page.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)", timeout=20000)
        page.evaluate("navigator.serviceWorker.ready")
    except Exception as e:  # noqa: BLE001
        problems.append(f"service worker never became ready: {str(e).splitlines()[0]}")
    page.reload(wait_until="load")
    if not page.evaluate("!!navigator.serviceWorker.controller"):
        problems.append("service worker does not control the page after a reload")
    # The promise is "works offline after your first visit": visit each language's home
    # page once online (that caches its font), then the door pages must open offline
    # from the precache without ever having been visited.
    for lang in LANGS:
        page.goto(base + LANGS[lang], wait_until="networkidle")
    page.wait_for_timeout(1000)
    ctx.set_offline(True)
    page.on("requestfailed", lambda r: problems.append(f"offline: could not load {r.url.replace(base, '/')}"))
    for lang in LANGS:
        for pid in ("home", "use"):
            url = base + LANGS[lang] + PAGES[pid]
            try:
                res = page.goto(url, wait_until="domcontentloaded")
                h1 = page.evaluate("document.querySelector('h1') && document.querySelector('h1').textContent.trim()")
                if not res or res.status != 200 or not h1:
                    problems.append(f"offline: {url} gave {res and res.status}, heading {h1!r}")
            except Exception as e:  # noqa: BLE001
                problems.append(f"offline: {url} failed: {str(e).splitlines()[0]}")
    ctx.close()
    print(f"  offline copy  {'OK' if not problems else f'{len(problems)} problem(s)'}")
    return problems


def check_deep(links: set[str], base: str) -> list[str]:
    """Links to a part of another page: the id must exist in that built page."""
    import re
    prefix = "/" + base.split("/", 3)[3] if base.count("/") > 3 else "/"
    bad = []
    for link in sorted(links):
        path, _, frag = link.partition("#")
        rel = path[len(prefix):] if path.startswith(prefix) else path.lstrip("/")
        f = SITE / rel / "index.html" if (not rel or rel.endswith("/")) else SITE / rel
        if not f.exists():
            bad.append(f"deep link to a missing page: {link}"); continue
        if not re.search(r'\bid="' + re.escape(frag) + '"', f.read_text("utf-8")):
            bad.append(f"deep link to a missing part: {link}")
    return bad


def check_external(urls: set[str]) -> list[str]:
    bad = []
    for url in sorted(urls):
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,application/pdf,*/*"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                status = r.status
        except urllib.error.HTTPError as e:
            status = e.code
        except Exception as e:  # noqa: BLE001 - report any network failure
            status = f"error {e.__class__.__name__}"
        print(f"  {status}  {url}")
        if status != 200:
            bad.append(f"external link {status}: {url}")
    return bad


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", help="site URL (default: serve site/ locally)")
    ap.add_argument("--langs", nargs="+", default=list(LANGS))
    ap.add_argument("--viewports", nargs="+", default=VIEWPORTS)
    ap.add_argument("--pages", nargs="+", default=list(PAGES))
    ap.add_argument("--themes", nargs="+", default=THEMES)
    ap.add_argument("--no-external", action="store_true", help="skip checking external links")
    ap.add_argument("--no-shots", action="store_true", help="skip screenshots")
    ap.add_argument("--shots-all", action="store_true", help="screenshots at every viewport")
    args = ap.parse_args()

    httpd = None
    base = args.base
    if not base:
        base, httpd = serve()
    if not base.endswith("/"):
        base += "/"

    report: dict[str, list[str]] = {}
    externals: set[str] = set()
    deep: set[str] = set()
    with sync_playwright() as p:
        # SwiftShader gives headless Chrome WebGL, so the 3D path is tested too.
        browser = p.chromium.launch(channel="chrome", args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
        print(f"Checking {base}")
        for lang in args.langs:
            for pid in args.pages:
                for theme in args.themes:
                    for vp in args.viewports:
                        shots = not args.no_shots and (args.shots_all or (vp in SHOT_VIEWPORTS and theme == "day"))
                        report[f"{lang} {pid} {theme} {vp}"] = check_page(browser, base, lang, pid, theme, vp, shots, externals, deep)
        report["offline copy"] = check_offline(browser, base)
        browser.close()
    report["deep links"] = check_deep(deep, base)

    if not args.no_external:
        print(f"External links ({len(externals)}):")
        report["external links"] = check_external(externals)

    if httpd:
        httpd.shutdown()

    failed = {k: v for k, v in report.items() if v}
    print()
    for k, v in failed.items():
        print(f"FAIL {k}")
        for line in v:
            print(f"   - {line}")
    print(f"\n{len(report) - len(failed)}/{len(report)} checks passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
