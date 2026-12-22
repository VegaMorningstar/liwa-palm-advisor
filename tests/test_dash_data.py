"""The dashboard's data, checked as data: shapes, areas, ranges, the tile pyramid and the region file.

These run on the files in site/ (nothing is downloaded). They exist so that "it looked right when I clicked around" becomes
"it is right": every block outline is a valid polygon whose stated hectares match an independent geodesic area, every index value
is physically possible, every score is finite, and every tile a client could ask for inside the study area exists.
"""
import json
import math
from pathlib import Path

import pytest

shapely = pytest.importorskip("shapely")
pyproj = pytest.importorskip("pyproj")
from shapely.geometry import shape  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
DASH, MAPS = ROOT / "site" / "dash", ROOT / "site" / "maps" / "liwa"
GEOD = pyproj.Geod(ellps="WGS84")

blocks = json.loads((DASH / "blocks.json").read_text(encoding="utf-8"))["features"]
meta = json.loads((DASH / "meta.json").read_text(encoding="utf-8"))
fields = json.loads((DASH / "fields.json").read_text(encoding="utf-8"))["features"]
analytics = json.loads((DASH / "analytics.json").read_text(encoding="utf-8"))
mmeta = json.loads((MAPS / "meta.json").read_text(encoding="utf-8"))


def test_every_block_is_a_valid_polygon_inside_the_study_area():
    w, s, e, n = meta["bbox"]
    ids = [f["properties"]["id"] for f in blocks]
    assert len(ids) == len(set(ids)) == 132
    for f in blocks:
        g = shape(f["geometry"])
        assert g.is_valid and not g.is_empty and g.area > 0, f["properties"]["id"]
        x0, y0, x1, y1 = g.bounds
        tol = 0.002   # about 200 m: the study box is the tile extent, and one block's edge overhangs it by about 90 m
        assert w - tol <= x0 and x1 <= e + tol and s - tol <= y0 and y1 <= n + tol, f["properties"]["id"]
        assert (DASH / "block" / f"{f['properties']['id']}.json").exists()


def test_stated_hectares_match_an_independent_geodesic_area():
    worst = 0.0
    for f in blocks:
        ha = abs(GEOD.geometry_area_perimeter(shape(f["geometry"]))[0]) / 1e4
        stated = f["properties"]["ha"]
        worst = max(worst, abs(ha - stated) / max(stated, 0.1))
        assert abs(ha - stated) <= max(0.15, 0.03 * stated), (f["properties"]["id"], stated, round(ha, 2))
    assert worst < 0.5


RANGE = {"ndvi": (-1, 1), "ndmi": (-1, 1), "ndre": (-1, 1), "si": (0, 1)}


def test_every_index_value_is_physically_possible():
    for f in blocks:
        for k, (lo, hi) in RANGE.items():
            v = f["properties"].get(k)
            assert v is None or lo <= v <= hi, (f["properties"]["id"], k, v)
        rec = json.loads((DASH / "block" / f"{f['properties']['id']}.json").read_text(encoding="utf-8"))
        for o in rec["series"]:
            for k, (lo, hi) in RANGE.items():
                assert o.get(k) is None or lo <= o[k] <= hi, (rec["id"], o["date"], k, o[k])


STATUSES = {"flag", "watch", "normal", "crop", "gone", "unknown"}


def test_every_field_is_a_valid_shape_with_a_status_and_possible_numbers():
    ids = [f["properties"]["id"] for f in fields]
    assert len(ids) == len(set(ids)) == meta["blocks"] > 7000
    w, s, e, n = meta["bbox"]
    for f in fields:
        p, g = f["properties"], shape(f["geometry"])
        assert g.is_valid and g.area > 0, p["id"]
        assert w - .03 <= p["lon"] <= e + .03 and s - .03 <= p["lat"] <= n + .03, p["id"]
        assert p["status"] in STATUSES and p["src"] in {"official", "traced", "part"} and p["ha"] > 0
        assert p.get("risk") is None or 0 <= p["risk"] <= 1
        assert len(p["yr"]) == len(analytics["years"])
        if p["status"] == "flag":
            assert p["since"], p["id"]


def test_counts_and_hectares_add_up():
    for s in STATUSES:
        mine = [f["properties"]["ha"] for f in fields if f["properties"]["status"] == s]
        assert len(mine) == meta["status_counts"][s] == analytics["counts"][s]
        assert abs(sum(mine) - analytics["ha"][s]) < 1.5


def test_traced_hectares_match_an_independent_geodesic_area():
    traced = [f for f in fields if f["properties"]["src"] != "official"]
    stated = sum(f["properties"]["ha"] for f in traced)
    measured = sum(abs(GEOD.geometry_area_perimeter(shape(f["geometry"]))[0]) for f in traced) / 1e4
    assert abs(measured - stated) / stated < 0.03


def test_series_files_hold_every_field_and_stay_in_range():
    n = len(analytics["dates"])
    for f in fields:
        p = f["properties"]
        pack = _pack(p["k"])[p["id"]]
        assert len(pack["d"]) == len(pack["v"]) == len(pack["u"]) == len(pack["f"])
        assert all(0 <= j < n for j in pack["d"]) and all(-150 <= v <= 950 for v in pack["v"])


def test_the_farm_report_has_possible_numbers_and_every_village_is_on_the_map():
    w, s, e, n = meta["bbox"]
    sides = {None, "n", "ne", "e", "se", "s", "sw", "w", "nw"}
    for f in fields:
        pack = _pack(f["properties"]["k"])[f["properties"]["id"]]
        if "in" in pack:
            weak, green, side = pack["in"]
            assert 0 <= weak and 0 <= green and weak + green <= 101 and side in sides
        if "rk" in pack:
            assert pack["rk"][0] is None or 0 <= pack["rk"][0] <= 100
        if "ht" in pack:
            assert all(v is None or abs(v) < 15 for v in pack["ht"])
        p = f["properties"]
        assert shape(f["geometry"]).buffer(1e-5).contains(shapely.geometry.Point(p["lon"], p["lat"])), p["id"]      # the label stands on its field
    for q in json.loads((DASH / "places.json").read_text(encoding="utf-8")):
        assert w <= q["lon"] <= e and s <= q["lat"] <= n and q["en"] and q["ar"]


_packs = {}


def _pack(k):
    if k not in _packs:
        _packs[k] = json.loads((DASH / "series" / f"{k}.json").read_text(encoding="utf-8"))
    return _packs[k]


def test_the_backtest_is_complete_and_the_desert_is_steady():
    b = analytics["backtest"]
    assert b["cases"] > 5000 and 0 < b["base_rate"] < 1 and 0.5 < b["auc"] <= 1
    assert "2024" <= b["from"][:4] and b["to"] < analytics["last"]
    kept = [(int(p[0][5:7]), p[2]) for p in analytics["qc"]["points"] if p[3]]
    mean = sum(v for _, v in kept) / len(kept)
    assert (sum((v - mean) ** 2 for _, v in kept) / len(kept)) ** 0.5 / mean < 0.05
    for month, v in kept:       # the high summer sun makes the dunes read a little darker every year, so compare like with like
        near = [x for m, x in kept if min((m - month) % 12, (month - m) % 12) <= 1]
        assert abs(v - sum(near) / len(near)) / mean < 0.12


def _tile_range(z):
    w, s, e, n = mmeta["bbox"]
    f = lambda lon, lat: (int((lon + 180) / 360 * 2**z), int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2**z))  # noqa: E731
    (x0, y1), (x1, y0) = f(w, s), f(e, n)
    return x0, y0, x1, y1


@pytest.mark.parametrize("layer,ext,zmax", [("satellite", "webp", 13), ("vegetation", "png", 13), ("vegetation_then", "png", 13), ("change", "png", 13), ("terrain", "png", 11)])
def test_the_tile_pyramid_has_no_gaps(layer, ext, zmax):
    missing = []
    for z in range(8, zmax + 1):
        x0, y0, x1, y1 = _tile_range(z)
        missing += [f"{z}/{x}/{y}" for x in range(x0, x1 + 1) for y in range(y0, y1 + 1) if not (MAPS / layer / str(z) / str(x) / f"{y}.{ext}").exists()]
    assert not missing, f"{layer}: {len(missing)} tiles missing, first {missing[:3]}"


def test_field_outlines_form_a_clean_map():
    """No two fields claim the same ground (beyond the 10 cm rounding of the published coordinates), and every field's hectares
    match its outline. scripts/farmwatch/refine.py makes this so; a reviewer checks it first."""
    import numpy as np
    tr = pyproj.Transformer.from_crs(4326, 32639, always_xy=True)
    gs = [shapely.transform(shape(f["geometry"]), lambda c: np.column_stack(tr.transform(c[:, 0], c[:, 1]))) for f in fields]
    tree = shapely.STRtree(gs)
    i, j = tree.query(gs, predicate="intersects")
    k = i < j
    worst = max((gs[a].intersection(gs[b]).area for a, b in zip(i[k], j[k])), default=0.0)
    assert worst < 10, f"two fields share {worst:.0f} m²"
    for f, g in zip(fields, gs):
        if f["properties"]["src"] == "traced":
            assert abs(g.area / 1e4 - f["properties"]["ha"]) <= 0.06, f["properties"]["id"]
