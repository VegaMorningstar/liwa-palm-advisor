"""Import readings written on paper at the farm.

CSV columns (header row required):
  farm_id,kind,date,value,depth,note
  farm_01,water,2026-12-12,6.2,,
  farm_01,soil,2026-12-12,3.1,0-30,
  farm_01,soil,2026-12-12,4.4,30-60,
kind = water (EC mS/cm) | soil (EC 1:1, depth 0-30 or 30-60).
Rows are checked against the meter range; bad rows are reported, not imported.
    python scripts/import_csv.py readings.csv [--dry-run]
"""
import argparse
import csv
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from advisor import db
from advisor.bot import parse


def load(path, con, dry=False):
    ok, bad = 0, []
    farms = {r[0] for r in con.execute("SELECT farm_id FROM farms")}
    with open(path, newline="", encoding="utf-8-sig") as f:
        for n, row in enumerate(csv.DictReader(f), start=2):
            try:
                d = date.fromisoformat(row["date"].strip())
                r = parse.reading(row["value"])
                if row["farm_id"] not in farms:
                    raise ValueError(f"unknown farm {row['farm_id']}")
                if r.status != "ok":
                    raise ValueError(f"value {row['value']!r}: {r.status}")
                if row["kind"] == "water":
                    sql = ("INSERT INTO readings(farm_id, user_id, ec_ms_cm, source, confirmed, taken_at) VALUES (?,?,?,?,1,?)",
                           (row["farm_id"], "paper", r.value, "paper", d.isoformat()))
                elif row["kind"] == "soil" and row.get("depth") in ("0-30", "30-60"):
                    sql = ("INSERT INTO soil_tests(farm_id, user_id, depth, ec_1to1, confirmed, taken_at) VALUES (?,?,?,?,1,?)",
                           (row["farm_id"], "paper", row["depth"], r.value, d.isoformat()))
                else:
                    raise ValueError(f"kind {row['kind']!r} / depth {row.get('depth')!r}")
                if not dry:
                    con.execute(*sql)
                ok += 1
            except (ValueError, KeyError) as e:
                bad.append(f"line {n}: {e}")
    con.commit()
    return ok, bad


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("csv")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    ok, bad = load(a.csv, db.connect(), a.dry_run)
    print(f"{'would import' if a.dry_run else 'imported'} {ok} rows")
    for b in bad:
        print("  skipped", b)
    sys.exit(1 if bad else 0)
