"""Usability tasks (docs/USABILITY_TASKS.md): each task starts on the home page of one language, on a phone
(390 x 844, touch), and must be done in 3 taps or fewer. Scrolling is not a tap.

A task passes when, after its taps, its goal is true: the target part of the page is on screen, or the page
is in the asked language or theme. Exit code 1 if any task fails in any language.

Usage:
    python scripts/build_site.py
    python scripts/usability_test.py                # serves site/ itself on a free port
    python scripts/usability_test.py --langs en ar
"""
from __future__ import annotations

import argparse
import functools
import http.server
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

SITE = Path(__file__).resolve().parents[1] / "site"
LANGS = {"en": "", "hi": "hi/", "ar": "ar/", "ur": "ur/"}

# (number, short name, taps as CSS selectors, goal)
# goal: ("visible", selector) | ("lang", code) | ("theme", name)
TASKS = [
    (1, "Try a reading", ["main a.btn[href$='use/#try']"], ("visible", "#try")),
    (2, "Find the weekly steps for workers", [".hm-pages a[href$='use/']", '.on-page a[href="#weekly"]'], ("visible", "#weekly")),
    (3, "Find out what a reply means", [".hm-pages a[href$='use/']", '.on-page a[href="#advice"]'], ("visible", "#advice")),
    (4, "Find out how a farm joins", [".hm-pages a[href$='use/']", '.on-page a[href="#join"]'], ("visible", "#join")),
    (5, "Find out what data is kept", [".hm-pages a[href$='use/']", '.on-page a[href="#privacy"]'], ("visible", "#privacy")),
    (6, "Watch the bot demo", [".hm-pages a[href$='use/']", '.on-page a[href="#bot"]'], ("visible", "#bot")),
    (7, "See the salt under a palm", ['.foot-nav a[href$="partners/"]', '.on-page a[href="#journey"]'], ("visible", "#journey")),
    (8, "Find the data sources", ['.foot-nav a[href$="community/"]', '.on-page a[href="#data"]'], ("visible", "#data")),
    (9, "Look up the word SAVI", ['.foot-nav a[href$="sources/#terms"]', '.gl-jump a[href="#gg-sat"]'], ("visible", "#gg-sat")),
    (10, "Check what works today", ['.foot-nav a[href$="sources/#status"]'], ("visible", "#status h2")),
    (11, "Switch to Arabic", ['.lang-menu summary', '.lang-menu-list a[hreflang="ar"]'], ("lang", "ar")),
    (12, "Turn on the night theme", [".foot-tools [data-theme-toggle]"], ("theme", "night")),
]


def serve() -> tuple[str, socketserver.TCPServer]:
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):  # no line per request
            pass
    handler = functools.partial(Quiet, directory=str(SITE))
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{httpd.server_address[1]}/", httpd


def run_task(browser, base: str, lang: str, task) -> str | None:
    num, name, taps, (kind, want) = task
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True,
                              reduced_motion="reduce")
    page = ctx.new_page()
    page.set_default_timeout(10000)   # static pages on this machine: a control not found by then is missing
    try:
        page.goto(base + LANGS[lang], wait_until="load")
        if len(taps) > 3:
            return "more than 3 taps"
        for sel in taps:
            el = page.locator(sel).first
            el.scroll_into_view_if_needed()
            el.tap()
            page.wait_for_load_state("load")
            page.wait_for_timeout(500)
        if kind == "visible":
            ok = page.evaluate("""(s) => { const e = document.querySelector(s); if (!e) return false;
                const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.height > 0; }""", want)
        elif kind == "lang":
            ok = page.evaluate("document.documentElement.lang") == want
        else:
            ok = page.evaluate("document.documentElement.dataset.theme") == want
        return None if ok else f"goal not reached ({kind} {want})"
    except Exception as e:  # noqa: BLE001 - report any failure as a failed task
        return f"{e.__class__.__name__}: {str(e).splitlines()[0][:120]}"
    finally:
        ctx.close()


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base")
    ap.add_argument("--langs", nargs="+", default=list(LANGS))
    args = ap.parse_args()
    httpd = None
    base = args.base
    if not base:
        base, httpd = serve()
    fails = 0
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        for task in TASKS:
            row = []
            for lang in args.langs:
                err = run_task(browser, base, lang, task)
                row.append(f"{lang} {'ok' if not err else 'FAIL: ' + err}")
                fails += bool(err)
            print(f"{task[0]:2}. {task[1]:36} {len(task[2])} tap(s)   " + " | ".join(row))
        browser.close()
    if httpd:
        httpd.shutdown()
    print(f"\n{len(TASKS) * len(args.langs) - fails}/{len(TASKS) * len(args.langs)} passed.")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
