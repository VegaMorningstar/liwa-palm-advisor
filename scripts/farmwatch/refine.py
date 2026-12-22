"""Step 2d. Clean the field outlines into a map a surveyor would accept: no overlaps, no roads, no shops, whole farm buildings.

The traced outlines (fields.py) follow 10 m pixels and were simplified one by one, so neighbours overlapped and edges ran in
stair steps; public roads and town buildings at the edge of a green patch ended up inside a field. This step keeps every
field's id, and with it its ten-year record, and redraws its outline:

  1. one coverage     every field is painted on a 2 m grid. Where two outlines claimed the same ground it goes to the field it
                      lies deeper inside, so shared borders run down the middle. Official MOCCAE blocks keep their ground.
  1b. trim          a traced field is trimmed, from the outside in, where it reaches more than 15 m beyond any ground that
                      grew anything in four winters since 2017 at 10 m (green10.py): the 20 m trace often ran out into the
                      sand. Bare ground enclosed by a farm stays part of it.
  2. smooth           the coverage is turned back into outlines and simplified as a whole (shared borders stay shared),
                      which replaces the 10 m stair steps with straight runs.
  3. roads out        public roads from OpenStreetMap are cut out at their width (a measured width where mapped, else a
                      typical width for the road class). Farm tracks and paths stay: they run inside farms.
  4. buildings        every building footprint (OpenStreetMap, Microsoft) touching a field is sorted into farm or not farm:
                      not farm when it stands in industrial, commercial, military, school, hospital or similar ground, in a
                      dense block of buildings (a town), or near a tagged shop, fuel station, mosque, school or office.
                      Large untagged footprints are left alone (greenhouses, or false traces on dunes).
                      Not-farm buildings are cut out with a 3 m margin; a farm building cut by the outline is taken in whole.
  5. not farmland     a field that is greenery along public roads (a verge, a roundabout, a town park: it runs along public
                      roads for half its edge and is narrow, or sits in town), a field mostly inside industrial or other
                      non-farm ground, or one too small after the cuts, is taken off the map and listed in
                      refine_report.json with the reason.
  Lanes and service roads that run mostly inside one field are that farm's own tracks and stay in the field.

    python scripts/farmwatch/refine.py          ->  .cache/farmwatch/refine/{fields.geojson, removed.geojson, refine_report.json}
    python scripts/farmwatch/refine.py --apply  ->  also writes the new outlines into site/dash/fields.json and liwa-fields.csv

Data: context.py (Overture Maps: OpenStreetMap, Microsoft ML Buildings).
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import duckdb
import numpy as np
import shapely
from cube import CACHE, ROOT, X0, Y1
from pyproj import Transformer
from rasterio import features
from rasterio.transform import from_origin
from scipy import ndimage as nd
from shapely.geometry import mapping, shape

OUT = CACHE / "refine"
CTX = CACHE / "context"
DASH = ROOT / "site" / "dash"
SRC = OUT / "fields_traced.json"       # input: a copy of site/dash/fields.json taken before the first --apply
CELL = 2.0                 # metres per pixel of the coverage grid
SIGMA = 3.0                # metres: how far the smoothing looks (the trace was made of 10 m pixels)
FINAL = 0                  # metres: a last simplification of the whole map. Off: at 2 m it saved a tenth of the file but cut
                           # buildings again; the outlines are already simplified at 5 m before the cuts
SIMPLIFY = 3.0             # metres: removes the 2 m grid jogs (finer than the 10 m pixels the trace came from)
MIN_PART = 0.05            # ha: pieces smaller than this after the cuts are dropped
MIN_FIELD = 0.4            # ha: a field smaller than this after the cuts is no longer a farm plot
NONFARM_SHARE = 0.4        # a field with this share inside non-farm ground is not farmland
# half the width of a road, by class, where OpenStreetMap has no width: a two-lane Liwa road with shoulders is about 10 m wide,
# trunk and primary roads are mostly dual carriageways
HALF = {"motorway": 18, "trunk": 15, "primary": 10, "secondary": 7, "tertiary": 5.5, "residential": 4, "unclassified": 3.5,
        "living_street": 3.5, "service": 2.5, "unknown": 3, "standard_gauge": 4}
NONFARM_LAND = {"industrial", "commercial", "retail", "military", "barracks", "hospital", "school", "university", "college",
                "quarry", "landfill", "cemetery", "construction", "railway", "pitch", "park", "religious", "airport",
                "aerodrome", "garages", "depot", "fuel", "parking"}
FARM_BUILDING = {"shed", "stable", "greenhouse", "barn", "farm_auxiliary", "cowshed", "sty", "farm", "silo"}
BIG = 1500                 # m²: an untagged footprint this large is a greenhouse, a shade house or a false trace on a dune
                           # (Microsoft's machine tracing finds "buildings" on bare sand): it is neither cut out nor taken in
fwd = Transformer.from_crs(4326, 32639, always_xy=True).transform
inv = Transformer.from_crs(32639, 4326, always_xy=True).transform


def utm(g):
    return shapely.transform(g, lambda c: np.column_stack(fwd(c[:, 0], c[:, 1])))


def lonlat(g):
    return shapely.transform(g, lambda c: np.column_stack(inv(c[:, 0], c[:, 1])))


def read(name: str, where: str = "true") -> list[dict]:
    c = duckdb.connect()
    cols = [r[0] for r in c.sql(f"DESCRIBE SELECT * FROM '{CTX / name}.parquet'").fetchall()]
    rows = c.sql(f"SELECT * FROM '{CTX / name}.parquet' WHERE {where}").fetchall()
    out = []
    for r in rows:
        d = dict(zip(cols, r))
        d["geom"] = utm(shapely.from_wkb(bytes(d.pop("wkb"))))
        out.append(d)
    return out


# ---------- 1 and 2: one clean coverage ----------

def clusters(geoms: list) -> list[list[int]]:
    """Groups of fields that touch (or nearly), so each group can be painted on its own small grid."""
    tree = shapely.STRtree(geoms)
    i, j = tree.query([g.buffer(2) for g in geoms], predicate="intersects")
    parent = list(range(len(geoms)))

    def root(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for a, b in zip(i.tolist(), j.tolist()):
        ra, rb = root(a), root(b)
        if ra != rb:
            parent[ra] = rb
    groups: dict[int, list[int]] = {}
    for k in range(len(geoms)):
        groups.setdefault(root(k), []).append(k)
    return list(groups.values())


EVER = NOW = EVER_LVL = NOW_LVL = None    # SAVI x 200 on the 10 m grid (green10.py): the best of four winters since 2017, and of the last two
GROWN = 0.11        # SAVI: a little above the dunes (0.08 +/- 0.012 at 20 m, noisier at 10 m)
EDGE_TOL = 0.0      # m: a field may reach this far beyond the traced edge of its plant cover
GAP = 5             # 2 m pixels: gaps between crowns up to about 20 m stay inside the planting
GROW = 12.0         # m: how far a field may grow over plant cover touching it


def load_far() -> None:
    global EVER, NOW
    f = CACHE / "green10.npz"
    if not f.exists():
        print("green10.npz missing: outer edges are not trimmed (run green10.py)", flush=True)
        return
    d = np.load(f)
    EVER = d["savi"]
    NOW = np.maximum(d["savi_2023"], d["savi_2026"]) if "savi_2026" in d.files else EVER
    global EVER_LVL, NOW_LVL
    EVER_LVL, NOW_LVL = level(EVER), level(NOW)


LEVEL_CAP = 0.14    # a sparse orchard beside a dense windbreak keeps its thin rows
SAND = 0.085        # SAVI of open sand at 10 m (dune median, green10.py)


def level(a: np.ndarray) -> np.ndarray:
    """Where the edge of a planting lies between pixels: half way from sand to the planting's own cover nearby (the densest
    30 m within 50 m), never below GROWN. A dense grove's edge pixel that holds a few crowns is then outside, a sparse
    planting keeps its thin rows."""
    loc = nd.maximum_filter(nd.uniform_filter(a.astype("float32"), 3), 5) / 200
    return (np.clip(SAND + 0.5 * (loc - SAND), GROWN, LEVEL_CAP) * 200).astype("uint8")


def green_at(a: np.ndarray, lv: np.ndarray, x0: float, y1: float, h: int, w: int) -> np.ndarray:
    """Plant cover on a 2 m grid: above GROWN, and in the 10 m next to bare ground, also above the half-way level."""
    sv, lvl = sample(a, x0, y1, h, w), sample(lv, x0, y1, h, w)
    coarse = sv >= GROWN
    near_sand = nd.distance_transform_edt(coarse) * CELL <= 10
    return coarse & ((sv >= lvl) | ~near_sand)


def sample(a: np.ndarray, x0: float, y1: float, h: int, w: int) -> np.ndarray:
    """Bilinear SAVI at the centres of a 2 m grid: the green edge falls between 10 m pixels, not on their borders."""
    ry = (Y1 - (y1 - (np.arange(h) + 0.5) * CELL)) / 10 - 0.5
    rx = ((x0 + (np.arange(w) + 0.5) * CELL) - X0) / 10 - 0.5
    i0 = np.floor(ry).astype(int).clip(0, a.shape[0] - 2)
    j0 = np.floor(rx).astype(int).clip(0, a.shape[1] - 2)
    ty = (ry - i0).clip(0, 1)[:, None].astype("float32")
    tx = (rx - j0).clip(0, 1)[None, :].astype("float32")
    r0, r1, c0, c1 = i0.min(), i0.max() + 2, j0.min(), j0.max() + 2
    A = a[r0:r1, c0:c1].astype("float32") / 200
    ii, jj = i0 - r0, j0 - c0
    rows = A[ii] * (1 - ty) + A[ii + 1] * ty
    return rows[:, jj] * (1 - tx) + rows[:, jj + 1] * tx


def coverage(geoms: list, official: list[bool], gone: list[bool]) -> list:
    """Every field painted on a 2 m grid, contested ground to the field it lies deeper inside (official blocks first). The
    traced fields are then smoothed: each pixel goes to whichever field (or open ground) is strongest around it within about
    5 m, which rounds off the 10 m pixel steps of the trace the way a surveyor would draw the line. Official blocks keep their
    published outline. Back to outlines, simplified together so shared borders stay shared."""
    out = [None] * len(geoms)
    sig = SIGMA / CELL
    for gi, grp in enumerate(clusters(geoms)):
        x0, y0, x1, y1 = shapely.total_bounds([geoms[k] for k in grp])
        pad = 6 * SIGMA
        x0, y1 = np.floor(x0 / CELL) * CELL - pad, np.ceil(y1 / CELL) * CELL + pad
        w, h = int((x1 - x0 + pad) / CELL) + 2, int((y1 - y0 + pad) / CELL) + 2
        tr = from_origin(x0, y1, CELL, CELL)
        best = np.full((h, w), -1.0, "float32")
        lab = np.zeros((h, w), "int32")
        masks = {}
        for n, k in enumerate(grp, 1):
            m = features.rasterize([(geoms[k], 1)], out_shape=(h, w), transform=tr).astype(bool)
            if not m.any():
                continue
            sl = nd.find_objects(m.astype("uint8"))[0]
            sl = tuple(slice(max(s.start - 1, 0), s.stop + 1) for s in sl)
            depth = nd.distance_transform_edt(m[sl]).astype("float32") + (1e5 if official[k] else 0)
            sub_best, sub_lab = best[sl], lab[sl]
            win = m[sl] & (depth > sub_best)
            sub_best[win], sub_lab[win] = depth[win], n
            if official[k]:
                masks[n] = m
        # edge: a traced field ends at the traced edge of its plant cover (last two winters; the best since 2017 for a
        # field that has died back, so its outline still shows where it was)
        if NOW is not None:
            now, ever = green_at(NOW, NOW_LVL, x0, y1, h, w), green_at(EVER, EVER_LVL, x0, y1, h, w)
            disk = nd.generate_binary_structure(2, 1)
            off = np.zeros(len(grp) + 1, bool)
            off[1:] = [official[k] for k in grp]
            # grow: a field takes in plant cover touching it, up to GROW m out, where no other field has it (the 10 m trace
            # stopped short of windbreaks and edge rows, and its stair steps stay wherever the planting carries on)
            nowc = nd.binary_closing(now, disk, iterations=GAP)
            for _ in range(int(GROW / CELL)):
                d = nd.maximum_filter(lab, size=3)
                take = (lab == 0) & nowc & (d > 0) & ~off[d]
                if not take.any():
                    break
                lab[take] = d[take]
            idx = np.arange(1, len(grp) + 1)
            mn, me = np.asarray(nd.mean(now, lab, idx)), np.asarray(nd.mean(ever, lab, idx))
            use_ever = np.zeros(len(grp) + 1, bool)
            use_ever[1:] = np.array([gone[k] for k in grp]) | (np.nan_to_num(mn) < 0.5 * np.nan_to_num(me))
            green = np.where(use_ever[lab], ever, now) & (lab > 0) & ~off[lab]
            green = nd.binary_closing(green, disk, iterations=GAP)          # gaps between crowns
            if EDGE_TOL >= CELL:        # (scipy: iterations=0 means 'until nothing changes')
                green = nd.binary_dilation(green, disk, iterations=int(EDGE_TOL / CELL))
            far = (lab > 0) & ~green
            if masks:
                far &= ~np.isin(lab, list(masks))
            # only from the outside in: bare ground enclosed by a farm stays part of it
            open_ground = far | (lab == 0)
            comp, _ = nd.label(open_ground)
            edge = np.unique(np.concatenate([comp[0], comp[-1], comp[:, 0], comp[:, -1]]))
            lab[far & np.isin(comp, edge[edge > 0])] = 0
        # smoothing: open ground and every traced field compete on blurred shares
        r = int(np.ceil(4 * sig))
        score = nd.gaussian_filter((lab == 0).astype("float32"), sig)
        smooth = np.zeros_like(lab)
        for n, k in enumerate(grp, 1):
            if official[k]:
                continue
            ys, xs = np.nonzero(lab == n)
            if not len(ys):
                continue
            sl = (slice(max(ys.min() - r, 0), ys.max() + r + 1), slice(max(xs.min() - r, 0), xs.max() + r + 1))
            v = nd.gaussian_filter((lab[sl] == n).astype("float32"), sig)
            sb, ss = score[sl], smooth[sl]
            win = v > sb
            sb[win], ss[win] = v[win], n
        for n, m in masks.items():          # official blocks exactly as published
            smooth[smooth == n] = 0
            smooth[m & (lab == n)] = n
        smooth[np.isin(smooth, list(masks)) & ~np.isin(lab, list(masks))] = 0
        parts: dict[int, list] = {}
        for g, v in features.shapes(smooth, mask=smooth > 0, transform=tr):
            parts.setdefault(int(v), []).append(shape(g))
        polys = [shapely.union_all(parts.get(n, [])) for n in range(1, len(grp) + 1)]
        have = [p for p in polys if not p.is_empty]
        simple = iter(shapely.coverage_simplify(have, SIMPLIFY) if have else [])
        for k, p in zip(grp, polys):
            out[k] = shapely.make_valid(next(simple)) if not p.is_empty else shapely.Polygon()
        if gi % 500 == 0:
            print("coverage group", gi, flush=True)
    return out


# ---------- 3 and 4: roads and buildings ----------

INNER = {"unclassified", "service", "unknown"}     # can be a public lane or a track inside one farm


def roads(fields: list) -> list:
    """Road strips to cut out. A lane or service road that runs mostly inside one field is that farm's own track: it stays."""
    keep = [r for r in read("roads") if r["class"] in HALF]
    tree = shapely.STRtree(fields)
    inner = 0
    kept = []
    for r in keep:
        if r["class"] in INNER and r["geom"].length > 0:
            hit = tree.query(r["geom"], predicate="intersects")
            if len(hit) and max(r["geom"].intersection(fields[k]).length for k in hit) / r["geom"].length > 0.6:
                inner += 1
                continue
        kept.append(r)
    keep = kept
    print("farm tracks kept inside their farm:", inner, flush=True)
    bufs = [r["geom"].buffer(max(r["width"] / 2 if r["width"] else HALF[r["class"]], 2), cap_style="flat") for r in keep]
    print("roads cut out:", len(keep), flush=True)
    return bufs


NOT_FARM_TAGS = {"amenity": None, "shop": None, "office": None, "healthcare": None, "power": None, "man_made": None,
                 "tourism": {"hotel", "hostel", "guest_house", "motel", "theme_park", "museum", "attraction"}}
HARMLESS = {"shelter", "drinking_water", "toilets", "bench", "waste_basket", "parking", "parking_space"}


def places() -> list:
    """Shops, fuel stations, mosques, schools, offices, substations: OpenStreetMap points and Overture places."""
    pts = []
    for e in json.loads((CTX / "osm_poi.json").read_text("utf-8"))["elements"]:
        tg = e.get("tags", {})
        if any(k in tg and (v is None or tg[k] in v) and tg[k] not in HARMLESS for k, v in NOT_FARM_TAGS.items()):
            c = e.get("center") or e
            pts.append(utm(shapely.Point(c["lon"], c["lat"])))
    for p in read("places", "confidence >= 0.6"):
        if p["category"] and not any(w in p["category"] for w in ("farm", "agricultur", "geographic", "mountain", "historic")):
            pts.append(p["geom"])
    return pts


def nonfarm_ground() -> object:
    land = [x["geom"] for x in read("landuse") if (x["class"] in NONFARM_LAND or x["subtype"] in {"developed", "military", "medical", "education", "transportation", "resource_extraction", "landfill", "cemetery", "recreation"}) and x["geom"].geom_type in ("Polygon", "MultiPolygon")]
    return shapely.union_all(land) if land else shapely.Polygon()


def town(bs: list, farm_ground) -> np.ndarray:
    """Buildings that stand in a town: at least 12 house-sized buildings (60 to 800 m²) within 150 m, covering a twentieth of
    that circle. A date farm has a house, a store and some sheds, far apart; a greenhouse or shade-house block has a few large
    roofs side by side, so it is not counted, and neither is anything on mapped farmland or greenhouse ground."""
    pts = shapely.points([b["geom"].centroid.coords[0] for b in bs])
    area = np.array([b["geom"].area for b in bs])
    house = (area >= 60) & (area <= 800)
    tree = shapely.STRtree(pts[house])
    hidx = np.flatnonzero(house)
    i, j = tree.query(pts, predicate="dwithin", distance=150)
    count = np.bincount(i, minlength=len(bs)) - house
    cover = np.bincount(i, weights=area[hidx[j]], minlength=len(bs)) / (np.pi * 150 ** 2)
    on_farm = shapely.intersects(farm_ground, pts) if not farm_ground.is_empty else np.zeros(len(bs), bool)
    return (count >= 12) & (cover >= 0.05) & house & ~on_farm


def quality(fields: list, road_bufs: list, bgeom: list, kinds: np.ndarray) -> dict:
    """What a GIS reviewer checks first: overlaps, roads inside fields, buildings cut in two, town buildings inside fields,
    stair-step edges."""
    tree = shapely.STRtree(fields)
    i, j = tree.query(fields, predicate="intersects")
    k = i < j
    ov = shapely.area(shapely.intersection(np.array(fields)[i[k]], np.array(fields)[j[k]]))
    rt = shapely.STRtree(road_bufs)
    road = 0.0
    for g in fields:
        hit = rt.query(g, predicate="intersects")
        if len(hit):
            road += g.intersection(shapely.union_all([road_bufs[x] for x in hit])).area
    bt = shapely.STRtree(bgeom)
    fi2, bi = bt.query(fields, predicate="intersects")
    inside = shapely.area(shapely.intersection(np.array(fields)[fi2], np.array(bgeom)[bi])) / shapely.area(np.array(bgeom)[bi])
    farm = kinds[bi] == "farm"
    nonfarm = ~np.isin(kinds[bi], ["farm", "unsure"])
    cut = (inside > 0.05) & (inside < 0.95)

    def steps(g):
        c = shapely.get_coordinates(g)
        d = np.diff(c, axis=0)
        d = d[np.hypot(d[:, 0], d[:, 1]) > 0.5]
        a = np.degrees(np.arctan2(d[:, 1], d[:, 0])) % 90
        return float(np.mean((a < 2) | (a > 88))) if len(a) else 0.0
    return {"overlapping_pairs": int((ov > 1).sum()), "overlap_ha": round(float(ov.sum()) / 1e4, 1),
            "public_road_inside_fields_ha": round(road / 1e4, 1),
            "farm_buildings_cut_in_two": int((cut & farm).sum()),
            "non_farm_buildings_inside_fields": int((nonfarm & (inside > 0.05)).sum()),
            "share_of_edges_in_pixel_steps": round(float(np.mean([steps(g) for g in fields])), 2)}


def open_up(g):
    """Morphological opening by 3 m: removes slivers and spikes narrower than about 6 m, keeps straight corners."""
    g = shapely.make_valid(g)
    opened = shapely.make_valid(g.buffer(-3, join_style="mitre", mitre_limit=2).buffer(3, join_style="mitre", mitre_limit=2))
    try:
        return shapely.make_valid(shapely.intersection(opened, g, grid_size=0.01))
    except shapely.errors.GEOSException:
        return shapely.make_valid(shapely.intersection(shapely.make_valid(shapely.set_precision(opened, 0.01)), shapely.make_valid(shapely.set_precision(g, 0.01))))


def main() -> None:
    t0 = time.time()
    OUT.mkdir(parents=True, exist_ok=True)
    if not SRC.exists():                 # the traced outlines as fields.py and publish.py made them, kept as this step's input
        SRC.write_text((DASH / "fields.json").read_text("utf-8"))
    src = json.loads(SRC.read_text("utf-8"))
    F = src["features"]
    G0 = [utm(shape(f["geometry"])) for f in F]
    official = [f["properties"]["src"] == "official" for f in F]
    load_far()
    keep = OUT / "coverage.wkb.npy"
    if keep.exists() and keep.stat().st_mtime > max(SRC.stat().st_mtime, (CACHE / "green10.npz").stat().st_mtime if (CACHE / "green10.npz").exists() else 0, Path(__file__).stat().st_mtime):
        G = list(shapely.from_wkb(np.load(keep, allow_pickle=True)))
    else:
        G = coverage(G0, official, [f["properties"]["status"] == "gone" for f in F])
        np.save(keep, np.array(shapely.to_wkb(G), dtype=object), allow_pickle=True)
    print(f"coverage done in {time.time() - t0:.0f} s", flush=True)

    road_bufs = roads(G)
    rtree = shapely.STRtree(road_bufs)

    def near(tree, items, g):
        hit = tree.query(g, predicate="intersects")
        return shapely.union_all([items[k] for k in hit]) if len(hit) else None
    ground = nonfarm_ground()
    bs = read("buildings")
    farm_ground = shapely.union_all([x["geom"] for x in read("landuse") if x["subtype"] in ("agriculture", "horticulture") and x["geom"].geom_type in ("Polygon", "MultiPolygon")])
    in_town = town(bs, farm_ground)
    bgeom = [b["geom"] for b in bs]
    btree = shapely.STRtree(bgeom)
    gtree = shapely.STRtree(G)
    near_ground = shapely.STRtree([ground]) if not ground.is_empty else None

    pois = places()
    poi_tree = shapely.STRtree(pois) if pois else None
    kinds = []
    for b, t in zip(bs, in_town):
        cls = (b["class"] or "").lower()
        if cls in FARM_BUILDING:
            kinds.append("farm")
        elif t:
            kinds.append("town")
        elif poi_tree is not None and len(poi_tree.query(b["geom"], predicate="dwithin", distance=15)):
            kinds.append("tagged place")
        elif near_ground is not None and b["geom"].centroid.intersects(ground):
            kinds.append("non-farm ground")
        elif b["geom"].area > BIG:
            kinds.append("unsure")      # machine-traced and large: greenhouses, shade houses, or a false trace on a dune
        elif cls in {"industrial", "commercial", "retail", "public", "school", "hospital", "hangar", "apartments", "office", "hotel", "mosque", "civic"}:
            kinds.append(cls)
        else:
            kinds.append("farm")
    kinds = np.array(kinds)
    nf_idx = np.flatnonzero(~np.isin(kinds, ["farm", "unsure"]))
    nf_bufs = [bgeom[k].buffer(3, join_style="mitre") for k in nf_idx]
    ntree = shapely.STRtree(nf_bufs)
    shapely.prepare(ground)
    print("buildings:", len(bs), {k: int((kinds == k).sum()) for k in np.unique(kinds)}, flush=True)

    (OUT / "buildings.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": mapping(shapely.set_precision(lonlat(g), 1e-6)), "properties": {"kind": str(k), "cls": b["class"], "src": b["source"]}} for g, k, b in zip(bgeom, kinds, bs)]}))
    (OUT / "roads.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": mapping(shapely.set_precision(lonlat(g), 1e-6)), "properties": {}} for g in road_bufs]}))
    rep = {"fields_in": len(F), "removed": [], "roads_ha": 0.0, "buildings_out": 0, "buildings_whole": 0}
    official = [f["properties"]["src"] == "official" for f in F]
    new = []
    for n, (f, g, g0) in enumerate(zip(F, G, G0)):
        if n % 1000 == 0:
            print("cutting", n, f"{time.time() - t0:.0f} s", flush=True)
        p = f["properties"]
        if g.is_empty:
            rep["removed"].append({"id": p["id"], "why": "no ground left after the overlaps were settled"})
            continue
        before = g.area
        r = near(rtree, road_bufs, g)
        if r is not None:
            g = g.difference(r)
        rep["roads_ha"] += (before - g.area) / 1e4
        hit = btree.query(g, predicate="intersects")
        nf = [k for k in hit if kinds[k] not in ("farm", "unsure")]
        if nf:
            g = g.difference(near(ntree, nf_bufs, g))
            rep["buildings_out"] += len(nf)
        if f["properties"]["src"] != "official":       # slivers left by the cuts: nothing narrower than about 6 m survives
            g = open_up(g)
        new.append([f, g, hit])
    # farm buildings: never cut in two. A building goes whole to the field that holds most of it if that is at least half of
    # it, and comes out of every other field; a building mostly outside the fields comes out of them all.
    owners: dict[int, list] = {}
    for n, (f, g, hit) in enumerate(new):
        for k in hit:
            if kinds[k] == "farm":
                a = bgeom[k].intersection(g).area
                if a > 0.01:
                    owners.setdefault(int(k), []).append((a, n))
    add: dict[int, list] = {}
    sub: dict[int, list] = {}
    for k, own in owners.items():
        own.sort(reverse=True)
        whole = own[0][0] >= 0.5 * bgeom[k].area
        for i, (a, n) in enumerate(own):
            if whole and i == 0:
                if a < 0.98 * bgeom[k].area:
                    add.setdefault(n, []).append(bgeom[k])
            else:
                sub.setdefault(n, []).append(bgeom[k])
    for n, item in enumerate(new):
        g = item[1]
        if n in sub:
            g = g.difference(shapely.union_all(sub[n]))
        if n in add:
            a = shapely.union_all(add[n])
            block = [x for x in (near(rtree, road_bufs, a), near(ntree, nf_bufs, a)) if x is not None]
            g = shapely.union_all([g, a.difference(shapely.union_all(block)) if block else a])
            rep["buildings_whole"] += len(add[n])
        item[1] = g
    rep["buildings_moved_out_whole"] = sum(len(v) for v in sub.values())
    # official blocks exactly as published; then any ground two fields still share goes to the first of them
    for item, g0, off in zip(new, G0, official):
        if off:
            item[1] = g0
    final = [item[1] for item in new]
    tree = shapely.STRtree(final)
    for n in range(len(final)):
        if official[n]:
            continue
        hit = [k for k in tree.query(final[n], predicate="intersects") if k != n and (official[k] or k < n)]
        if hit:
            final[n] = final[n].difference(shapely.union_all([final[k] for k in hit]))
    for item, g in zip(new, final):
        item[1] = g
    public = shapely.union_all([r["geom"].buffer(HALF[r["class"]] + 12) for r in read("roads") if r["class"] in {"motorway", "trunk", "primary", "secondary", "tertiary", "residential"}])
    shapely.prepare(public)
    # streets of a town grid: residential streets. A field half within 60 m of them, where they are dense (1 km within
    # 200 m), is a windbreak, courtyard or garden of the housing district; in the farm villages the same tag is used for
    # farm lanes, but never that densely (checked on imagery: no farm reached it, 22 Dec 2026)
    resi = [r["geom"] for r in read("roads") if r["class"] in {"residential", "living_street"}]
    rtree2 = shapely.STRtree(resi)
    reviewed = {k: v for k, v in json.loads((Path(__file__).parent / "not_farmland.json").read_text("utf-8")).items() if not k.startswith("_")}
    ctree = shapely.STRtree(shapely.points([b["geom"].centroid.coords[0] for b in bs]))
    # one last pass over the whole map: 2 m simplification of the traced fields together (shared borders stay shared), which
    # drops the extra points of the smoothed curves and the road edges; official blocks stay as published
    idx = [n for n, item in enumerate(new) if not official[n] and not item[1].is_empty]
    try:
        if not FINAL:
            raise shapely.errors.GEOSException("off")
        def polys_only(g):
            g = shapely.make_valid(g)
            ps = [q for q in shapely.get_parts(g) if q.geom_type == "Polygon"] if g.geom_type == "GeometryCollection" else [g]
            return shapely.union_all(ps) if ps else shapely.Polygon()
        cover = [polys_only(new[n][1]) for n in idx]
        keep_i = [i for i, g in enumerate(cover) if not g.is_empty]
        idx, cover = [idx[i] for i in keep_i], [cover[i] for i in keep_i]
        simple = shapely.coverage_simplify(cover, FINAL)
        offs = [n for n in range(len(new)) if official[n]]
        otree = shapely.STRtree([new[n][1] for n in offs])
        for n, g in zip(idx, simple):
            g = shapely.make_valid(g)
            hit = otree.query(g, predicate="intersects")
            if len(hit):
                g = shapely.make_valid(g.difference(shapely.union_all([new[offs[k]][1] for k in hit])))
            new[n][1] = g
    except shapely.errors.GEOSException as e:
        if FINAL:
            print("final simplification skipped:", e, flush=True)
    feats, gone, kept = [], [], []
    for f, g, _ in new:
        p = dict(f["properties"])
        g = shapely.make_valid(g)
        polys = sorted((q for q in (g.geoms if hasattr(g, "geoms") else [g]) if q.geom_type == "Polygon" and q.area >= MIN_PART * 1e4), key=lambda q: -q.area)
        # a detached piece stays only if it is a real piece of farm: at least 0.3 ha and on average 12 m wide
        polys = polys[:1] + [q for q in polys[1:] if q.area >= 3000 and 2 * q.area / q.length >= 12]
        g = shapely.MultiPolygon(polys) if len(polys) > 1 else (polys[0] if polys else shapely.Polygon())
        ha = g.area / 1e4
        share = g.intersection(ground).area / g.area if not g.is_empty and not ground.is_empty else 0.0
        town_share = p.get("town", 0) or 0
        why = None
        if p["src"] != "official" and not g.is_empty:
            per = g.boundary
            road_adj = per.intersection(public).length / per.length
            width = 2 * g.area / per.length
            nb = len(ctree.query(g.buffer(150), predicate="intersects"))
            green_strip = (road_adj >= 0.5 and width < 35) or road_adj >= 0.75 or (road_adj >= 0.4 and nb >= 10 and width < 45)
            near = [resi[k] for k in rtree2.query(g.buffer(200), predicate="intersects")]
            zone = g.buffer(200)
            street_len = sum(x.intersection(zone).length for x in near)
            if street_len >= 1000:
                s60 = g.intersection(shapely.union_all(near).buffer(60)).area / g.area
                town_grid = (s60 >= 0.5 and width < 60) or (ha < 1.5 and s60 >= 0.3)
            else:
                town_grid = False
        else:
            green_strip = town_grid = False
        if p["src"] != "official":
            if p["id"] in reviewed:
                why = f"checked on imagery: {reviewed[p['id']]}, not a farm"
            elif town_grid:
                why = "inside a housing district (a windbreak, courtyard or garden), not a farm"
            elif green_strip:
                why = "greenery along public roads (a verge, roundabout or park), not a farm"
            elif ha < MIN_FIELD:
                why = f"only {ha:.2f} ha left after roads and buildings were taken out"
            elif share >= NONFARM_SHARE:
                why = f"{share:.0%} of it lies in industrial, commercial or other non-farm ground"
        out = {"type": "Feature", "geometry": mapping(lonlat(g if not g.is_empty else shape(f["geometry"]))), "properties": p}
        if why:
            p["why"] = why
            gone.append(out)
            rep["removed"].append({"id": p["id"], "status": p["status"], "why": why})
            continue
        p["ha"] = round(ha, 1) if p["src"] != "official" else p["ha"]
        out["geometry"] = mapping(shapely.set_precision(lonlat(g), 1e-6))
        feats.append(out)
        kept.append(g)
    rep["fields_out"] = len(feats)
    newg = kept          # measured before the coordinates are rounded to 6 decimals (about 10 cm) for the website
    rep["before"] = quality(G0, road_bufs, bgeom, kinds)
    rep["after"] = quality(newg, road_bufs, bgeom, kinds)
    rep["roads_ha"] = round(rep["roads_ha"], 1)
    rep["ha_out"] = round(sum(f["properties"]["ha"] for f in feats))
    (OUT / "fields.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": feats}))
    (OUT / "removed.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": gone}))
    (OUT / "refine_report.json").write_text(json.dumps(rep, indent=1))
    print(json.dumps({k: v for k, v in rep.items() if k != "removed"}, indent=1), "removed:", len(rep["removed"]), f"in {time.time() - t0:.0f} s")
    if "--apply" in sys.argv:
        apply(feats, rep)


def apply(feats: list, rep: dict) -> None:
    """Write the clean outlines where the website and the bot read them. Every other number of a field is kept: it was measured
    on the satellite pixels, which do not move. The label point moves inside the new outline if the old one fell outside."""
    import csv
    for f in feats:
        g = shape(f["geometry"])
        p = f["properties"]
        p.pop("why", None)
        if not g.contains(shapely.Point(p["lon"], p["lat"])):
            q = g.point_on_surface() if g.geom_type == "Polygon" else max(g.geoms, key=lambda x: x.area).point_on_surface()
            p["lon"], p["lat"] = round(q.x, 5), round(q.y, 5)
    (DASH / "fields.json").write_text(json.dumps({"type": "FeatureCollection", "features": feats}, separators=(",", ":")))
    keep = {f["properties"]["id"]: f["properties"] for f in feats}
    with open(DASH / "liwa-fields.csv", encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    with open(DASH / "liwa-fields.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]))
        w.writeheader()
        for r in rows:
            if r["id"] in keep:
                r["ha"], r["lat"], r["lon"] = keep[r["id"]]["ha"], round(keep[r["id"]]["lat"], 4), round(keep[r["id"]]["lon"], 4)
                w.writerow(r)
    meta = json.loads((DASH / "meta.json").read_text("utf-8"))
    meta["blocks"] = len(feats)
    meta["ha"] = round(sum(f["properties"]["ha"] for f in feats))
    meta["status_counts"] = {k: sum(f["properties"]["status"] == k for f in feats) for k in meta["status_counts"]}
    meta["outlines"] = {"refined": str(__import__("datetime").date.today()), "removed_not_farmland": len(rep["removed"]), "quality": rep["after"]}
    (DASH / "meta.json").write_text(json.dumps(meta, indent=1))
    an = json.loads((DASH / "analytics.json").read_text("utf-8"))
    an["counts"] = meta["status_counts"]
    an["ha"] = {k: round(sum(f["properties"]["ha"] for f in feats if f["properties"]["status"] == k)) for k in an["ha"]}
    an["left_out"]["not_farmland"] = len(rep["removed"])
    (DASH / "analytics.json").write_text(json.dumps(an, separators=(",", ":")))
    print("applied:", meta["blocks"], "fields,", meta["ha"], "ha,", meta["status_counts"])


if __name__ == "__main__":
    main()
