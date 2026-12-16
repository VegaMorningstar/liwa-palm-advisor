"""Register a pilot farm in the local database and print its join code.

The farm's approximate area centre is used only to fetch weather; it stays in
the local, git-ignored advisor.db and is never exported.
    python scripts/add_farm.py farm_01 --lat <lat> --lon <lon> [--code LIWA1]
"""
import argparse
import secrets
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from advisor import alerts, db

ap = argparse.ArgumentParser()
ap.add_argument("farm_id")
ap.add_argument("--lat", type=float, required=True)
ap.add_argument("--lon", type=float, required=True)
ap.add_argument("--code")
ap.add_argument("--blocks", nargs="*", default=[], help="dashboard block ids on this farm, for example p0002 p0003")
a = ap.parse_args()
code = (a.code or "LIWA-" + secrets.token_hex(2)).upper()
con = db.connect()
con.execute("INSERT OR REPLACE INTO farms(farm_id, join_code, lat, lon, created_at) VALUES (?,?,?,?,?)",
            (a.farm_id, code, a.lat, a.lon, db.now()))
con.commit()
if a.blocks:
    alerts.link(con, a.farm_id, a.blocks, alerts.read_blocks())
print(f"{a.farm_id}: join code {code}")
