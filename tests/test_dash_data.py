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
region = json.loads((DASH / "region.json").read_text(encoding="utf-8"))
mmeta = json.loads((MAPS / "meta.json").read_text(encoding="utf-8"))


def test_every_block_is_a_valid_polygon_inside_the_study_area():
    w, s, e, n = meta["bbox"]
    ids = [f["properties"]["id"] for f in blocks]
    assert len(ids) == len(set(ids)) == meta["blocks"] == 132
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
            v = f["properties"][k]
            assert v is None or lo <= v <= hi, (f["properties"]["id"], k, v)
        rec = json.loads((DASH / "block" / f"{f['properties']['id']}.json").read_text(encoding="utf-8"))
        for o in rec["series"]:
            for k, (lo, hi) in RANGE.items():
                assert o.get(k) is None or lo <= o[k] <= hi, (rec["id"], o["date"], k, o[k])


def test_scores_are_finite_and_flags_follow_the_rule():
    counts = {"normal": 0, "flag": 0, "unknown": 0}
    for f in blocks:
        p = f["properties"]
        counts[p["status"]] += 1
        for k, z in (p.get("z") or {}).items():
            assert z is None or (math.isfinite(z) and abs(z) < 25), (p["id"], k, z)   # the spread floor keeps scores sane
        if p["status"] == "flag":
            assert p["z"]["ndvi"] is not None and p["z"]["ndvi"] <= -1.5 or p["flags"], p["id"]
    assert counts == meta["status_counts"]


def test_the_change_numbers_add_up():
    for f in blocks:
        p = f["properties"]
        if "chg" in p:
            assert abs((p["chg_gain"] - p["chg_loss"]) - p["chg"]) <= 0.11, p["id"]
            assert 0 <= p["chg_loss"] <= 100 and 0 <= p["chg_gain"] <= 100 and p["chg_loss"] + p["chg_gain"] <= 100.2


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


def test_the_region_file_is_consistent_with_the_blocks():
    nD, nB = len(region["dates"]), len(region["ids"])
    assert nB == 132 and region["dates"] == sorted(region["dates"])
    assert len(region["ndvi"]) == len(region["z"]) == len(region["low"]) == nD
    assert all(len(r) == nB for r in region["ndvi"] + region["z"])
    for row, zrow, (lo, m) in zip(region["ndvi"], region["z"], region["low"]):
        assert m == sum(z is not None for z in zrow) and lo == sum(z is not None and z <= region["alert_z"] for z in zrow)
        assert all(v is None or -1 <= v <= 1 for v in row)
    for k in ("then", "now"):
        assert set(region["green"][k]["used"]) <= set(region["green"][k]["km2"])


def test_estimated_patches_are_marked_as_estimates_and_stay_off_the_official_blocks():
    est = json.loads((DASH / "estimated.json").read_text(encoding="utf-8"))
    assert "Not an official boundary" in est["note"]
    official = [shape(f["geometry"]) for f in blocks]
    from shapely.strtree import STRtree
    tree = STRtree(official)
    for f in est["features"]:
        p = f["properties"]
        assert set(p) == {"id", "ha", "kind"}, p                  # nothing that looks like a reading or a status
        assert p["id"].startswith("e") and p["kind"] in {"patch", "area"} and p["ha"] >= 3
        g = shape(f["geometry"])
        assert g.is_valid and not g.is_empty
        for i in tree.query(g):
            assert g.intersection(official[i]).area <= 0.05 * official[i].area, p["id"]   # not drawn over an official block
