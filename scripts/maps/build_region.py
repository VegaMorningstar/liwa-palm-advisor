"""Region-level series for the dashboard's Analysis section, computed from the per-block files the dashboard already ships.

For every picture date, for every block that had >= 70% clear pixels, the block's NDVI and its score z against the same
weeks of the other baseline years: the same rule the weekly flag uses (median and MAD of the +-15-day window, spread never below
the floor, at least 4 earlier values). Writes site/dash/region.json:
  dates   the picture dates kept (at least MIN_BLOCKS blocks scored)
  ids     block ids, in the order of the columns below
  ndvi    [date][block] -> NDVI or null
  z       [date][block] -> score or null
  green   km2 of green area (80 m) on each full-coverage day of the map's two periods, with the days used and dropped
  low     per date: how many of the scored blocks were at or under the alert level (z <= -1.5), and how many were scored
This counts single pictures. The weekly flag on the map needs two in a row, so these counts are higher than the flagged number.
Run after build_dashboard.py:  .venv/bin/python scripts/maps/build_region.py
"""
from __future__ import annotations
import json, sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src"))
from advisor.engine.stress import baseline as base_stats, z_score  # noqa: E402

BASE_YEARS = (2023, 2024, 2025)
MIN_CLEAR, FLOOR, ALERT, MIN_BLOCKS = 0.70, 0.03, -1.5, 90


def gap(a: str, b: str) -> int:
    g = abs(date.fromisoformat(a).timetuple().tm_yday - date.fromisoformat(b).timetuple().tm_yday)
    return min(g, 365 - g)


def main():
    files = sorted((ROOT / "site/dash/block").glob("p*.json"))
    ids, per = [], []
    for f in files:
        rec = json.loads(f.read_text(encoding="utf-8"))
        ids.append(rec["id"])
        obs = [o for o in rec["series"] if o.get("ndvi") is not None and (o.get("clear") or 0) >= MIN_CLEAR]
        row = {}
        for o in obs:
            peers = [q["ndvi"] for q in obs if int(q["date"][:4]) in BASE_YEARS and q["date"][:4] != o["date"][:4] and gap(q["date"], o["date"]) <= 15]
            z = None
            if len(peers) >= 4:
                med, mad = base_stats(peers)
                z = z_score(o["ndvi"], med, mad, floor=FLOOR)
            row[o["date"]] = (o["ndvi"], z)
        per.append(row)
    all_dates = sorted({d for r in per for d in r})
    keep = [d for d in all_dates if sum(1 for r in per if d in r and r[d][1] is not None) >= MIN_BLOCKS]
    ndvi = [[round(r[d][0], 3) if d in r else None for r in per] for d in keep]
    z = [[round(r[d][1], 1) if d in r and r[d][1] is not None else None for r in per] for d in keep]
    low = [[sum(1 for v in row if v is not None and v <= ALERT), sum(1 for v in row if v is not None)] for row in z]
    mm = json.loads((ROOT / "site/maps/liwa/meta.json").read_text(encoding="utf-8"))
    green = {k: {"km2": mm[k]["day_green_km2_80m"], "used": mm[k]["dates"], "dropped": mm[k]["dropped_days"]} for k in ("then", "now")}
    out = {"dates": keep, "ids": ids, "ndvi": ndvi, "z": z, "low": low, "alert_z": ALERT, "min_clear": MIN_CLEAR, "green": green}
    p = ROOT / "site/dash/region.json"
    p.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print(f"{len(keep)} dates x {len(ids)} blocks -> {p.stat().st_size // 1024} KB")
    for d, (lo, n) in zip(keep, low):
        print(d, f"{lo}/{n}")


if __name__ == "__main__":
    main()
