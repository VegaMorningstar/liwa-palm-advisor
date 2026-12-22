"""A boundary drawn on the website map arrives, is checked, and is kept with the right farm."""
import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest
from test_flows import con, join, say  # noqa: F401

from advisor import alerts, boundary

ROOT = Path(__file__).resolve().parents[1]
SQUARE = [(53.7800, 23.1400), (53.7830, 23.1400), (53.7830, 23.1430), (53.7800, 23.1430)]       # about 307 x 332 m


def code(pts):
    digits = "0123456789abcdefghijklmnopqrstuvwxyz"

    def b36(n):
        s = ""
        while n:
            n, r = divmod(n, 36)
            s = digits[r] + s
        return s or "0"
    return "_".join(f"{b36(round((x - 53) * 1e5))}.{b36(round((y - 22) * 1e5))}" for x, y in pts)


@pytest.fixture(autouse=True)
def fields(monkeypatch):
    monkeypatch.setattr(alerts, "read_blocks", lambda *a: {"f0001": {"id": "f0001", "status": "normal", "pass": "2026-12-16", "flags": []}})


def test_decode_and_area():
    p = boundary.decode(code(SQUARE))
    assert all(abs(a - b) < 1e-5 for q, r in zip(p, SQUARE) for a, b in zip(q, r))
    assert 10.1 < boundary.hectares(p) < 10.3


@pytest.mark.parametrize("pts", [SQUARE[:2], [(x + 3, y) for x, y in SQUARE], [SQUARE[0], SQUARE[2], SQUARE[1], SQUARE[3]],       # two corners, off the map, a bow tie
                                 [(53.78, 23.14), (53.7801, 23.14), (53.7801, 23.1401)], [(53.3, 22.85), (54.3, 22.85), (54.3, 23.4)]])         # tiny, huge
def test_what_is_not_a_farm_is_refused(pts):
    assert boundary.decode(code(pts)) is None


def test_the_bot_keeps_the_line_and_links_the_fields(con):  # noqa: F811
    join(con)
    out = say(con, f"FIELD f0001\nBOUNDARY {code(SQUARE)}")
    assert "boundary is saved: 10.2 hectares" in out[0]["body"] and "f0001 is linked" in out[1]["body"]
    [f] = boundary.export(con)["features"]
    assert f["properties"]["farm_id"] == "farm_01" and len(f["geometry"]["coordinates"][0]) == 5
    assert "could not read" in say(con, "BOUNDARY 1.1_2.2_3.3")[0]["body"]
    assert len(boundary.export(con)["features"]) == 1                      # a damaged one never replaces a good one


def test_sent_before_joining_it_waits_for_the_farm(con):  # noqa: F811
    assert say(con, f"BOUNDARY {code(SQUARE)}")[0]["type"] == "list"
    for m in ("lang_en", "consent_yes", "LIWA1", "method_drip", "40", "pools_no", "unit_ds_m"):
        say(con, m)
    assert any("boundary is saved" in m["body"] for m in say(con, "role_worker"))


def test_the_tool_and_the_field_map_agree():
    """The page adds up squares the way the analysis does: the same bare-sand level, and nearly the same record for a whole field."""
    from PIL import Image
    from shapely.geometry import Point, shape
    js, py = (ROOT / "site/assets/dash/draw.js").read_text("utf-8"), (ROOT / "scripts/farmwatch/model.py").read_text("utf-8")
    assert "SAND = 0.10," in js and "SAND_NDVI = 0.10" in py
    n, errors = 2 ** 13 * 256, []
    feats = json.loads((ROOT / "site/dash/fields.json").read_text("utf-8"))["features"]
    px = lambda r: [((x + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(y))) / math.pi) / 2 * n) for x, y in r]  # noqa: E731
    for f in [f for f in feats if f["properties"]["status"] == "normal" and f["properties"]["ha"] > 4][::60]:
        gm = f["geometry"]
        polys = [gm["coordinates"]] if gm["type"] == "Polygon" else gm["coordinates"]
        g = shape({"type": "MultiPolygon", "coordinates": [[px(r) for r in poly] for poly in polys]})
        x0, y0, x1, y1 = map(int, g.bounds)
        got = [[] for _ in range(10)]
        for x in range(x0, x1 + 2):
            for y in range(y0, y1 + 2):
                t = ROOT / f"site/dash/years/{x >> 8}_{y >> 8}.png"
                if t.exists() and g.contains(Point(x + .5, y + .5)):
                    a = _tile(Image, t)
                    for s in range(10):
                        v = a.getpixel((x & 255, (s // 3) * 256 + (y & 255)))[s % 3]
                        if v:
                            got[s].append((v - 1) / 250 - .05 - .10)
        mine, theirs = [sum(v) / len(v) for v in got], f["properties"]["yr"]
        k = [i for i, v in enumerate(theirs) if v is not None]
        a, b = [mine[i] / max(mine) for i in k], [theirs[i] / max(theirs[j] for j in k) for i in k]
        errors.append(sum(abs(p - q) for p, q in zip(a, b)) / len(k))
    assert len(errors) >= 10 and sorted(errors)[len(errors) // 2] < 0.05


_open = {}


def _tile(Image, t):  # noqa: N803
    if t not in _open:
        _open[t] = Image.open(t).convert("RGB")
    return _open[t]


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_the_website_writes_the_code_the_bot_reads(tmp_path):
    src = (ROOT / "site/assets/dash/draw.js").read_text("utf-8")
    body = "\n".join(line for line in src.splitlines() if not line.startswith("import ")).replace("const D = S.dr, ", "const ")
    (tmp_path / "d.mjs").write_text(body + f"\nconst p = {json.dumps(SQUARE)}; console.log(JSON.stringify([encode(p), hectares(p), decode(encode(p)).length, crosses(p), crosses([p[0], p[2], p[1], p[3]])]));", "utf-8")
    c, ha, n, ok, bow = json.loads(subprocess.run(["node", str(tmp_path / "d.mjs")], capture_output=True, text=True, check=True).stdout)
    assert c == code(SQUARE) and n == 4 and ok is False and bow is True
    assert abs(ha - boundary.hectares(boundary.decode(c))) < 0.05
