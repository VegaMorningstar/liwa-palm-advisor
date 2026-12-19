"""Does every page still work on a weak computer? Plays the bad cases in Chrome and checks that a picture or the simple map
always takes the place of what could not run, with no page errors.

    python scripts/check_weak_devices.py     (needs Google Chrome and a built site; saves pictures with --shots DIR)

Cases: no WebGL at all; WebGL drawn by the processor; the graphics driver crashing while the map or the 3D is open; a processor
six times slower; a slow phone line; 2 cores; scripts switched off.
"""
from __future__ import annotations

import argparse
import functools
import gzip
import http.server
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SOFT = ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist"]
REAL = "localStorage.setItem('gpu-check','off')"          # treat the test browser's software graphics as a real chip
MAP_OK = "document.querySelector('#dash').classList.contains('ready')"
FLAT = "!!document.querySelector('.fw-flat')"
bad: list[str] = []


class Server(socketserver.ThreadingTCPServer):
    daemon_threads = True
    request_queue_size = 64


class Quiet(http.server.SimpleHTTPRequestHandler):
    """Text files are sent compressed, as GitHub Pages does."""
    def log_message(self, *a):
        pass

    def do_GET(self):
        f = Path(self.translate_path(self.path))
        f = f / "index.html" if f.is_dir() else f
        if not f.is_file() or f.suffix not in {".html", ".js", ".mjs", ".css", ".json", ".svg"}:
            return super().do_GET()
        body = gzip.compress(f.read_bytes(), 6)
        self.send_response(200)
        self.send_header("Content-Type", self.guess_type(str(f)))
        self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def check(name: str, ok: bool, extra: str = "") -> None:
    print(("ok   " if ok else "FAIL ") + name + (f"  ({extra})" if extra else ""))
    if not ok:
        bad.append(name)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--shots", type=Path)
    a = ap.parse_args()
    srv = Server(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT / "site")))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}/"

    with sync_playwright() as p:
        def opened(args, path, init="", js=True, size=(1366, 768), slow=0, net=None):
            b = p.chromium.launch(channel="chrome", args=args)
            c = b.new_context(viewport={"width": size[0], "height": size[1]}, service_workers="block", java_script_enabled=js)
            if init:
                c.add_init_script(init)
            pg = c.new_page()
            pg.errs = []
            pg.on("pageerror", lambda e: pg.errs.append(str(e)[:160]))
            cdp = c.new_cdp_session(pg)
            if slow:
                cdp.send("Emulation.setCPUThrottlingRate", {"rate": slow})
            if net:
                cdp.send("Network.enable")
                cdp.send("Network.emulateNetworkConditions", {"offline": False, "latency": net[1], "downloadThroughput": net[0] * 125, "uploadThroughput": net[0] * 60})
            pg.set_default_timeout(90000)
            pg.goto(base + path, wait_until="domcontentloaded")
            return b, pg

        def wait(pg, js, ms=45000):
            try:
                pg.wait_for_function(js, timeout=ms)
                return True
            except Exception:  # noqa: BLE001
                return False

        def shot(pg, name):
            if a.shots:
                a.shots.mkdir(exist_ok=True, parents=True)
                pg.wait_for_timeout(1500)
                pg.screenshot(path=str(a.shots / f"{name}.png"))

        near = "document.querySelector('#{}').scrollIntoView()"
        # 1. no WebGL at all, 2. WebGL drawn by the processor
        for name, args in (("no WebGL", ["--disable-3d-apis"]), ("processor-drawn WebGL", SOFT)):
            b, pg = opened(args, "dashboard/")
            check(f"{name}: simple map shows", wait(pg, MAP_OK + "&&" + FLAT))
            pg.evaluate("document.querySelector('.fw-top button').click()")
            check(f"{name}: a field opens from the list", wait(pg, "!!document.querySelector('#fw-back')", 5000))
            for layer in ("risk", "hot", "inside", "year", "trend", "gi", "status"):
                pg.evaluate(f"document.querySelector('[data-l={layer}]').click()")
                pg.wait_for_timeout(150)
            pg.evaluate("document.querySelector('#fw-soil').click()")
            shot(pg, "flat_" + name.split()[0])
            check(f"{name}: no errors on the map page", not pg.errs, "; ".join(pg.errs))
            b.close()
            b, pg = opened(args, "partners/")
            pg.evaluate(near.format("journey"))
            pg.wait_for_timeout(2500)
            check(f"{name}: journey shows pictures", pg.evaluate("!document.querySelector('#journey').classList.contains('jr-3d') && [...document.querySelectorAll('#journey img')].filter(i => i.complete && i.naturalWidth).length >= 3"))
            check(f"{name}: no errors on the impact page", not pg.errs, "; ".join(pg.errs))
            b.close()
            b, pg = opened(args, "mvp/")
            pg.evaluate(near.format("mission"))
            pg.wait_for_timeout(1500)
            check(f"{name}: mission shows the drawing", pg.evaluate("!!document.querySelector('.ms-svg') && !document.querySelector('.ms-stage.is-3d')"))
            pg.evaluate(near.format("mvp-dash"))
            pg.wait_for_timeout(1500)
            check(f"{name}: dashboard panel shows its picture", pg.evaluate("document.querySelector('#mvp-dash img').naturalWidth > 0"))
            check(f"{name}: no errors on the MVP page", not pg.errs, "; ".join(pg.errs))
            b.close()

        # 3. the graphics driver crashes while the page is open
        lose = "(c) => { const g = c.getContext('webgl2') || c.getContext('webgl'); g.getExtension('WEBGL_lose_context').loseContext(); }"
        b, pg = opened(SOFT, "dashboard/", REAL + ";localStorage.setItem('fw-map','full')")
        check("driver crash: full map was running", wait(pg, MAP_OK + "&&!" + FLAT, 80000))
        pg.eval_on_selector(".maplibregl-canvas", lose)
        check("driver crash: simple map takes over", wait(pg, FLAT, 8000) and not pg.errs, "; ".join(pg.errs))
        b.close()
        b, pg = opened(SOFT, "partners/", REAL + ";localStorage.setItem('jr-mode', JSON.stringify({m:'3d',t:Date.now()}))")
        pg.evaluate(near.format("journey"))
        check("driver crash: 3D journey was running", wait(pg, "!!window.__jr", 80000))
        # a jump over several chapters must leave one picture on the stage, never the globe or the map over the drawing (seen on 19 Dec)
        one = "(() => { const on = (q) => { const s = getComputedStyle(document.querySelector(q)); return s.visibility !== 'hidden' && +s.opacity > 0; }; return !on('.jr-earth') && !on('.jr-ground'); })()"
        for a_, b_ in ((0, 5), (1, 4)):
            for ch in (a_, b_):
                pg.evaluate("(n) => { const c = document.querySelectorAll('.jr-step .jr-card')[n]; scrollTo({ top: scrollY + c.getBoundingClientRect().top - innerHeight / 3, behavior: 'instant' }); }", ch)
                # drawn by the processor, the next frame can take seconds: judge the pictures only once the journey has got there
                there = wait(pg, f"document.querySelector('.jr-ui [aria-current=true]').dataset.go === '{ch}'", 40000)
            check(f"journey: jump from chapter {a_ + 1} to {b_ + 1} shows the drawing alone", there and wait(pg, one, 4000), "" if there else "never got there")
        shot(pg, "journey_3d")
        pg.eval_on_selector(".jr-stage canvas", lose)
        check("driver crash: journey falls back to pictures", wait(pg, "!document.querySelector('#journey').classList.contains('jr-3d')", 8000) and not pg.errs, "; ".join(pg.errs))
        shot(pg, "journey_after_crash")
        b.close()

        # 4. 3D that runs, but far too slowly (software graphics taken for a real chip, processor 6x slower)
        b, pg = opened(SOFT, "partners/", REAL, slow=6)
        pg.evaluate(near.format("journey"))
        check("too slow: journey changes to pictures by itself", wait(pg, "document.querySelector('#journey').dataset.tier === 'light' && !document.querySelector('#journey').classList.contains('jr-3d')", 90000))
        b.close()

        # 5. a slow processor and a slow line: how long until the words can be read
        for name, path in (("home", ""), ("mvp", "mvp/"), ("use", "use/"), ("dashboard", "dashboard/")):
            b, pg = opened(SOFT, path, slow=6, net=(1600, 150), size=(390, 844))
            pg.wait_for_load_state("load", timeout=90000)
            wait(pg, "performance.getEntriesByName('first-contentful-paint').length", 20000)
            t = pg.evaluate("performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 99999")
            kb = pg.evaluate("performance.getEntriesByType('resource').reduce((s, r) => s + r.encodedBodySize, 0) / 1024")
            check(f"slow phone on a slow line: {name} readable within 4 s", t < 4000, f"{t / 1000:.1f} s, {kb:.0f} KB sent")
            b.close()

        # 6. two cores: Lite mode by itself, and the reader can still undo it
        two = "Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>2})"
        b, pg = opened(SOFT, "", two)
        pg.wait_for_load_state("load")
        check("2 cores: Lite mode is on", pg.evaluate("document.documentElement.classList.contains('lite')"))
        check("2 cores: nothing moves", pg.evaluate("document.getAnimations().filter(a => a.playState === 'running').length") == 0)
        pg.evaluate("document.querySelector('.btn-foot[data-lite-toggle]').click()")
        check("2 cores: the reader can switch it off", pg.evaluate("!document.documentElement.classList.contains('lite') && localStorage.getItem('lite') === '0'"))
        b.close()

        # 7. no scripts
        for path in ("", "mvp/", "use/", "partners/", "community/", "dashboard/"):
            b, pg = opened(SOFT, path, js=False)
            check(f"no scripts: /{path} has a heading and text", pg.locator("h1").count() == 1 and len(pg.locator("main").inner_text()) > 400)
            b.close()
    print(f"\n{len(bad)} problem(s)")
    return int(bool(bad))


if __name__ == "__main__":
    sys.exit(main())
