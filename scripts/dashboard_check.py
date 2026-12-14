"""Dashboard regression check (run after scripts/build_site.py; serves site/ itself).

1. Phone (375 x 812, touch): the picture view must be on screen, not display:none, and draw all blocks
   (the <svg> `hidden` attribute once stayed set, so the phone dashboard was blank).
2. Desktop map: after "Weakest block", "Whole area" must bring all blocks back into view.
3. Keyboard: Escape closes the open block panel.

Usage:  .venv/bin/python scripts/dashboard_check.py      (exit code 1 on any failure)
"""
from __future__ import annotations

import json
import sys

from playwright.sync_api import sync_playwright

from usability_test import serve

ARGS = ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist"]


def main() -> int:
    base, httpd = serve()
    n_blocks = len(json.load(open(__file__.replace("scripts/dashboard_check.py", "site/dash/blocks.json")))["features"])
    bad: list[str] = []
    # the per-block change numbers (scripts/maps/zonal_change.py) must be on every block and add up
    for f in json.load(open(__file__.replace("scripts/dashboard_check.py", "site/dash/blocks.json")))["features"]:
        q = f["properties"]
        if q.get("chg") is None or not (0 <= q["chg_loss"] <= 100 and 0 <= q["chg_gain"] <= 100 and q["chg_loss"] + q["chg_gain"] <= 100.1) \
                or abs(q["chg"] - (q["chg_gain"] - q["chg_loss"])) > 0.15:
            bad.append(f"block {q.get('id')}: change numbers missing or inconsistent: {q}")
            break
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel="chrome", args=ARGS)
        # 1. phone, picture view
        ctx = b.new_context(viewport={"width": 375, "height": 812}, is_mobile=True, has_touch=True)
        pg = ctx.new_page(); pg.goto(base + "dashboard/", wait_until="load"); pg.wait_for_timeout(2500)
        r = pg.evaluate("""() => { const s = document.getElementById('dash-svg'), r = s.getBoundingClientRect();
            return {hidden: s.hasAttribute('hidden'), display: getComputedStyle(s).display, w: r.width, h: r.height,
                    paths: s.querySelectorAll('.dash-blk').length, mode: document.querySelector('#dash-app').dataset.mode} }""")
        if r["hidden"] or r["display"] == "none" or r["w"] < 200 or r["h"] < 200 or r["paths"] != n_blocks or r["mode"] != "svg":
            bad.append(f"phone picture view not visible: {r}")
        pg.locator(".dash-blk").first.click(force=True); pg.wait_for_timeout(800)
        if "Block" not in pg.locator("#dash-panel").inner_text():
            bad.append("phone: tapping a block did not open its panel")
        ctx.close()
        # 2 + 3. desktop map
        ctx = b.new_context(viewport={"width": 1366, "height": 850})
        # the site's battery saver turns on "lite" (picture view) when the test machine is unplugged and low; this check is about the map
        ctx.add_init_script("try { localStorage.setItem('lite', '0') } catch (e) {}")
        pg = ctx.new_page(); pg.goto(base + "dashboard/", wait_until="load")
        # wait for the map itself (not a fixed delay): on a busy machine it can take longer than a few seconds
        pg.wait_for_function("() => window.__dashMap && window.__dashMap.loaded()", timeout=90000); pg.wait_for_timeout(2000)
        count = "() => { const m = window.__dashMap; return m.queryRenderedFeatures({layers:['pins']}).map(f => f.properties.id).filter((v,i,a) => a.indexOf(v) === i).length }"
        pg.locator("button[data-view=weak]").click(); pg.wait_for_timeout(1000)  # click again mid-flight on purpose
        pg.locator("button[data-view=all]").click(); pg.wait_for_timeout(3000)
        seen = pg.evaluate(count)
        if seen != n_blocks:
            bad.append(f"Whole area shows {seen} of {n_blocks} blocks")
        pg.locator("button[data-view=weak]").click(); pg.wait_for_timeout(3500)
        pg.locator("#dash-panel").focus(); pg.keyboard.press("Escape"); pg.wait_for_timeout(500)
        if "glance" not in pg.locator("#dash-panel").inner_text().lower():
            bad.append("Escape did not close the block panel")
        b.close()
    httpd.shutdown()
    for m in bad:
        print("FAIL", m)
    print("dashboard checks:", "FAILED" if bad else "all passed")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
