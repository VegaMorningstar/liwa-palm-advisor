"""Read-only data endpoints for the farm dashboard (HANDOFF A1.4).

The public website is static: it reads the same files (site/dash/) that this router serves, so the two always agree.
This router adds what only the server knows: which blocks have a farm sending weekly readings, and those readings.

  GET /farms?bbox=w,s,e,n              block summaries in a map view (the glance layer)
  GET /farms/{id}                      one block, with its series, readings and diagnosis (the dive layer)
  GET /farms/{id}/timeseries?days=N    the chart data only
  GET /layers/soil-salinity?bbox=...   the Abu Dhabi soil survey polygons (reference overlay)

The weekly reading itself is written by the WhatsApp flow (advisor.bot.flows) into the `readings` table; this
router only reads it. It never returns phone numbers, contacts or names: a reading carries a role at most.

Rules (A1.6): a block with no weekly reading never gets a cause; only a vigour change, marked unattributed.
Satellite data shows palm stress, never soil salt.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta
from functools import lru_cache
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Query

from advisor.engine import salinity

ROOT = Path(__file__).resolve().parents[2]
DASH = ROOT / "site" / "dash"
router = APIRouter()

BOUNDARY_NOTE = "MOCCAE palm plantation map, downloaded 2018: a boundary date, not a survey of today"
SOIL_NOTE = "historical field survey, not a current-season reading"


# ---------------------------------------------------------------- diagnosis (pure, tested)
def diagnose(onboarded: bool, band: int | None, flags: list[str], et0_anomaly: bool | None = None, rain_anomaly: bool | None = None) -> dict:
    """The cause of a vigour dip, only where a weekly reading exists, and only from checks that actually fired.

    salinity   the meter reading is in a salty band (>= 1) and NDVI is low;
    drought    ET0/rain anomaly AND a real NDMI dip together (weather alone is never enough);
    nutrient   by elimination, with a NDRE dip; low confidence;
    unresolved a real vigour dip that none of the three explains: never silently pick one.
    """
    if not onboarded:
        return {"cause": None, "confidence": None, "basis": [], "note": "unattributed: no weekly reading for this block"}
    low = "ndvi_low" in flags
    if not low:
        return {"cause": "none", "confidence": "high", "basis": [], "note": "no vigour dip this week"}
    if band is not None and band >= 1:
        return {"cause": "salinity", "confidence": "high" if band >= 2 else "medium", "basis": ["ecw_reading"], "note": None}
    if (et0_anomaly or rain_anomaly) and "ndmi_low" in flags:
        return {"cause": "drought", "confidence": "medium", "basis": ["et0_ndmi_pair"], "note": None}
    if "ndre_low" in flags:
        return {"cause": "nutrient_deficiency_low_confidence", "confidence": "low", "basis": ["ndre"], "note": "NDRE is experimental on date palms"}
    return {"cause": "unresolved_possible_pest", "confidence": "low", "basis": [], "note": "salinity ruled out by the reading; no other check fired"}


# ---------------------------------------------------------------- data access
def _con():
    from advisor import db
    return db.connect()


def _bbox(s: str | None):
    if not s:
        return None
    try:
        w, so, e, n = (float(x) for x in s.split(","))
    except ValueError:
        raise HTTPException(400, "bbox must be west,south,east,north")
    return w, so, e, n


def _hit(geom: dict, bb) -> bool:
    xs, ys = [], []

    def walk(c):
        if isinstance(c[0], (int, float)):
            xs.append(c[0]); ys.append(c[1])
        else:
            for x in c:
                walk(x)
    walk(geom["coordinates"])
    return not (max(xs) < bb[0] or min(xs) > bb[2] or max(ys) < bb[1] or min(ys) > bb[3])


@lru_cache(maxsize=1)
def _blocks() -> dict:
    return json.loads((DASH / "blocks.json").read_text())


@lru_cache(maxsize=1)
def _soil() -> dict:
    return json.loads((DASH / "soil.json").read_text())


def _onboarded(con) -> set[str]:
    return {r["block_id"] for r in con.execute("SELECT block_id FROM blocks")}


def _readings(con, block_id: str) -> list[dict]:
    rows = con.execute(
        "SELECT r.taken_at, r.ec_ms_cm, u.role FROM readings r JOIN blocks b ON b.farm_id = r.farm_id "
        "LEFT JOIN users u ON u.user_id = r.user_id WHERE b.block_id = ? AND r.confirmed = 1 ORDER BY r.taken_at", (block_id,)).fetchall()
    return [{"date": r["taken_at"][:10], "ecw_dS_per_m": r["ec_ms_cm"], "fao29_band": salinity.band(r["ec_ms_cm"]),
             "submitted_by_role": r["role"] or "worker"} for r in rows]


# ---------------------------------------------------------------- routes
@router.get("/farms")
def farms(bbox: str | None = None):
    bb = _bbox(bbox)
    on = _onboarded(_con())
    out = []
    for f in _blocks()["features"]:
        if bb and not _hit(f["geometry"], bb):
            continue
        p = f["properties"]
        out.append({"id": p["id"], "area_ha": p["ha"], "onboarded": p["id"] in on, "status": p["status"],
                    "current": {k: p.get(k) for k in ("ndvi", "ndmi", "si", "ndre")}, "deviation_flags": p.get("flags", []),
                    "last_satellite_pass": p.get("pass"), "boundary_source_date": 2018})
    return {"blocks": out, "boundary_note": BOUNDARY_NOTE}


@router.get("/farms/{block_id}")
def farm(block_id: str):
    path = DASH / "block" / f"{block_id}.json"
    if not block_id.isalnum() or not path.exists():
        raise HTTPException(404, "unknown block")
    rec = json.loads(path.read_text())
    con = _con()
    on = block_id in _onboarded(con)
    readings = _readings(con, block_id) if on else []
    band = readings[-1]["fao29_band"] if readings else None
    flags = rec["current"].get("deviation_flags", [])
    return {**{k: rec[k] for k in ("id", "area_ha", "centroid", "current", "series")},
            "boundary_source_date": 2018, "boundary_note": BOUNDARY_NOTE, "onboarded": on,
            "weekly_readings": readings, "diagnosis": diagnose(on, band, flags),
            "soil_salinity_survey": {"category": rec["soil"]["category"], "survey_source": rec["soil"]["source"], "note": SOIL_NOTE}}


@router.get("/farms/{block_id}/timeseries")
def timeseries(block_id: str, days: int = Query(365, ge=7, le=2000)):
    path = DASH / "block" / f"{block_id}.json"
    if not block_id.isalnum() or not path.exists():
        raise HTTPException(404, "unknown block")
    rec = json.loads(path.read_text())
    since = (datetime.now(ZoneInfo("Asia/Dubai")).date() - timedelta(days=days)).isoformat()   # Liwa's date, not the server's
    return {"id": block_id, "series": [o for o in rec["series"] if o["date"] >= since]}


@router.get("/layers/soil-salinity")
def soil_salinity(bbox: str | None = None):
    bb = _bbox(bbox)
    feats = [f for f in _soil()["features"] if not bb or _hit(f["geometry"], bb)]
    return {"type": "FeatureCollection", "features": feats,
            "properties": {"source": "Environment Agency Abu Dhabi, Abu Dhabi Soil Survey, SoilSalinity0_50cm", "note": SOIL_NOTE}}
