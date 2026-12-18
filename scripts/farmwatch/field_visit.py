"""A one-day ground check: ten fields close together, half of them flagged by the satellite, in an order that does not say which.

Writes field_visit/ (local only, git-ignored): visit.html to print or open on a phone, and answers.html to open only after
the visit. Whoever looks at the palms must not know what the satellite said, or they will see what they expect to see.

    python scripts/farmwatch/field_visit.py [--lat 23.13 --lon 53.78]
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import math
import random
import time
from pathlib import Path

import httpx
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "field_visit"
Z, S = 17, 420


def km(a: tuple[float, float], b: tuple[float, float]) -> float:
    return math.hypot((a[0] - b[0]) * 102.3, (a[1] - b[1]) * 110.7)


def pix(lon: float, lat: float) -> tuple[float, float]:
    n = 2 ** Z * 256
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n


def tile(x: int, y: int) -> Image.Image:
    for k in range(5):
        try:
            r = httpx.get(f"https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{Z}/{y}/{x}", timeout=30)
            r.raise_for_status()
            return Image.open(io.BytesIO(r.content)).convert("RGB")
        except httpx.HTTPError:
            time.sleep(1 + k)
    return Image.new("RGB", (256, 256), (200, 190, 170))


def picture(f: dict) -> str:
    p = f["properties"]
    cx, cy = pix(p["lon"], p["lat"])
    h = S // 2
    im = Image.new("RGB", (S, S))
    for tx in range(int((cx - h) // 256), int((cx + h) // 256) + 1):
        for ty in range(int((cy - h) // 256), int((cy + h) // 256) + 1):
            im.paste(tile(tx, ty), (int(tx * 256 - cx + h), int(ty * 256 - cy + h)))
    d = ImageDraw.Draw(im)
    g = f["geometry"]
    for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]):
        d.line([(q[0] - cx + h, q[1] - cy + h) for q in (pix(a, b) for a, b in poly[0])], fill=(255, 230, 60), width=3)
    b = io.BytesIO()
    im.save(b, "JPEG", quality=82)
    return "data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode()


CSS = """<style>body{font:16px/1.5 "Segoe UI",system-ui,sans-serif;max-width:820px;margin:0 auto;padding:20px;color:#241811}h1{font:600 1.8rem Georgia,serif}h2{font:600 1.3rem Georgia,serif;margin:28px 0 8px}
.site{display:grid;grid-template-columns:300px 1fr;gap:18px;border:1px solid #d9c8ae;border-radius:12px;padding:14px;margin:14px 0;break-inside:avoid}.site img{width:100%;border-radius:8px}h3{margin:0 0 4px;font-size:1.15rem}
.r{display:flex;flex-wrap:wrap;gap:4px 16px;margin:5px 0}.b::before{content:"☐ "}.l{border-bottom:1px solid #999;display:inline-block;min-width:110px}a{color:#1f6f6a;font-weight:600}table{border-collapse:collapse;width:100%}td,th{border:1px solid #d9c8ae;padding:8px;text-align:start}
@media(max-width:640px){.site{grid-template-columns:1fr}}@media print{body{padding:0}a{color:#000}}</style>"""


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--lat", type=float)
    ap.add_argument("--lon", type=float)
    a = ap.parse_args()
    F = [f for f in json.loads((ROOT / "site/dash/fields.json").read_text("utf-8"))["features"] if f["properties"]["ha"] >= 2]
    P = [f["properties"] for f in F]
    weak = [i for i, p in enumerate(P) if p["status"] == "flag" and (p.get("loss") or 0) >= 0.2]
    ok = [i for i, p in enumerate(P) if p["status"] == "normal" and abs(p.get("loss") or 0) < 0.05 and (p.get("left") or 0) > 0.6]
    at = lambda i: (P[i]["lon"], P[i]["lat"])  # noqa: E731
    starts = [(a.lon, a.lat)] if a.lat else [at(i) for i in weak]
    # the tightest place with five weak fields and five normal ones
    reach = lambda c: sorted(km(c, at(i)) for i in weak)[4] + sorted(km(c, at(i)) for i in ok)[4]  # noqa: E731
    c = min(starts, key=reach)
    pick = sorted(weak, key=lambda i: km(c, at(i)))[:5] + sorted(ok, key=lambda i: km(c, at(i)))[:5]
    random.Random(20261217).shuffle(pick)
    order, left = [], list(pick)                # a short drive: always the nearest one next
    here = at(left[0])
    while left:
        j = min(left, key=lambda i: km(here, at(i)))
        order.append(j)
        left.remove(j)
        here = at(j)
    OUT.mkdir(exist_ok=True)
    stops = "/".join(f"{P[i]['lat']},{P[i]['lon']}" for i in order)
    cards = ""
    for n, i in enumerate(order):
        p = P[i]
        cards += f"""<div class="site"><div><img src="{picture(F[i])}" alt="Field {p['id']} from above"></div><div><h3>Stop {n + 1}: field {p['id']}</h3>
<div><a href="https://www.google.com/maps/dir/?api=1&destination={p['lat']},{p['lon']}">Directions</a> · {p['lat']:.4f}, {p['lon']:.4f} · {p['ha']} ha</div>
<div class="r"><span class="b">Farm</span><span class="b">Not a farm: <span class="l"></span></span></div>
<div class="r">Planted: <span class="b">palms</span><span class="b">fodder</span><span class="b">vegetables</span><span class="b">empty</span></div>
<div class="r">Dead or very yellow palms out of 10 looked at: <span class="l"></span></div>
<div class="r">White salt on soil: <span class="b">none</span><span class="b">some</span><span class="b">a lot</span></div>
<div class="r">Drippers: <span class="b">fine</span><span class="b">blocked</span><span class="b">leaking</span><span class="b">cannot see</span></div>
<div class="r">Water meter: <span class="l"></span> unit <span class="l" style="min-width:60px"></span></div>
<div class="r">Overall, does this field look: <span class="b">healthy</span><span class="b">weak</span><span class="b">dying or cleared</span></div>
<div class="r">Photos: <span class="b">1 wide view</span><span class="b">2 crowns</span><span class="b">3 ground</span><span class="b">4 drippers</span><span class="b">5 meter</span></div></div></div>"""
    (OUT / "visit.html").write_text(f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Liwa field check</title>{CSS}</head><body>
<h1>Liwa field check: ten fields</h1><p>Some of these fields look weak from space and some look normal. <b>This sheet does not say which</b>, so judge only what you see. Open the answers file after the last stop.</p>
<p><a href="https://www.google.com/maps/dir/{stops}">Whole route in Google Maps</a></p>
<h2>Before you go in</h2><ul><li>Stay on public roads unless the owner or farm manager says yes. Ask first, every time.</li><li>Say: "We are testing a free WhatsApp helper for palm farms. May we look at the palms and take photos of the trees and soil?"</li><li>No faces, number plates, name boards or house fronts in any photo.</li><li>If nobody is there, do photo 1 from the road and tick only what you can see.</li><li>Take water. Tell somebody your route.</li></ul>
<h2>The five photos at each stop</h2><table><tr><th>1 Wide view</th><td>From the edge, 10 or more palms in the picture. Shows if the field is alive.</td></tr><tr><th>2 Crowns</th><td>Three palms, looking up at the green part. Yellow, brown or drooping leaves show here.</td></tr><tr><th>3 Ground</th><td>The soil under a palm, with a pen or coin for size. White crust means salt.</td></tr><tr><th>4 Drippers</th><td>One working and, if you find one, one blocked or leaking.</td></tr><tr><th>5 Meter</th><td>The screen while it sits in the irrigation water. Only with permission.</td></tr></table>
<p>Keep location switched on in the camera, so each photo carries its place and time. Photograph the stop number on this sheet first: it separates the stops later.</p>
<h2>The stops</h2>{cards}<h2>If the farmer has five minutes</h2><ol><li>What worries you most: water, salt, pests, heat, workers, or cost?</li><li>Which warning would you want on your phone, and how many days before?</li><li>Who decides the watering: you, the owner, or somebody else? Where does the owner live?</li><li>Do you keep sheep, goats or camels?</li><li>Would you try the WhatsApp helper now? (Let them do it. Watch, do not help. Write down where they stop.)</li></ol></body></html>""", "utf-8")
    word = {"flag": "Weaker than usual", "normal": "Normal"}
    rows = "".join(f"<tr><td>{n + 1}</td><td>{P[i]['id']}</td><td><b>{word[P[i]['status']]}</b></td><td>{abs(P[i]['loss']) * 100:.0f}% {'weaker' if P[i]['loss'] > 0 else 'greener'} than usual</td><td>{P[i].get('since') or '–'}</td></tr>" for n, i in enumerate(order))
    (OUT / "answers.html").write_text(f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Answers: open after the visit</title>{CSS}</head><body><h1>What the satellite said</h1><p>Open only after the last stop. Count how many of the ten match what was seen on the ground.</p><table><tr><th>Stop</th><th>Field</th><th>Satellite</th><th>Against usual</th><th>Weak since</th></tr>{rows}</table></body></html>""", "utf-8")
    d = np.array([[km(at(i), at(j)) for j in order] for i in order])
    print([P[i]["id"] for i in order], f"all within {d.max():.1f} km of each other, centre {c[1]:.4f}, {c[0]:.4f}")


if __name__ == "__main__":
    main()
