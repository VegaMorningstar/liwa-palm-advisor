"""Make the owner-app demo database: one made-up demo farm with workers, readings, advice and weather warnings,
and a second farm with its own owner, so the demo can show that one owner never sees another's farm.

All of it is example data. No real farm, person or phone number: workers are random hashes with no contact row.

  .venv/bin/python scripts/owner_demo.py [--db owner_demo.db] [--password PW]
Then run the bot on it:  ADVISOR_DB=owner_demo.db .venv/bin/uvicorn advisor.bot.app:app --port 8000   → http://localhost:8000/owner/
"""
from __future__ import annotations

import argparse
import hashlib
import json
import secrets
import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from advisor import db  # noqa: E402
from advisor.engine.advice import FarmWeek, pick  # noqa: E402
from advisor.owner import store  # noqa: E402

FARM, OTHER = "farm_demo", "farm_other"
DEMO_FIELDS = ("f3668", "f3750", "f3629", "f3699")     # four small, adjacent planted areas near the oasis centre


def at(d: date, hour: int = 7) -> str:
    return datetime(d.year, d.month, d.day, hour, tzinfo=UTC).isoformat(timespec="seconds")


def fake_hash() -> str:
    return hashlib.sha256(secrets.token_bytes(32)).hexdigest()


def build(path: Path, password: str) -> dict:
    if path.exists():
        path.unlink()
    con = db.connect(path)
    db.ensure_demo(con)                       # farm_demo, the same demo farm as the website and the DEMO1 code
    con.execute("UPDATE farms SET livestock=1, meter_unit='ds_m', usual_minutes=40 WHERE farm_id=?", (FARM,))
    con.execute("INSERT INTO farms(farm_id, join_code, irrigation_method, usual_minutes, lat, lon, created_at) VALUES (?,?,?,?,?,?,?)",
                (OTHER, "OTHER1", "basin", 60, 23.10, 53.70, db.now()))
    today = date.today()
    # the demo farm sits on four adjacent planted areas of the public map (their outlines and satellite numbers are public);
    # everything else about it (workers, readings, advice) is made up. geom_wkt holds GeoJSON here.
    pub = {f["properties"]["id"]: f for f in json.load(open(ROOT / "site" / "dash" / "fields.json"))["features"]}
    for i, src in enumerate(DEMO_FIELDS, 1):
        f = pub[src]
        keep = {k: f["properties"].get(k) for k in ("ha", "yr", "trend", "status", "risk", "hot", "gi", "loss", "k")}
        con.execute("INSERT INTO blocks VALUES (?,?,?)", (f"demo_{i}", FARM, json.dumps({"geometry": f["geometry"], "src": src, **keep})))
    con.execute("INSERT INTO stress VALUES ('demo_3', 1, ?, ?)", (json.dumps({"why": "weaker than its last three years"}), db.now()))
    con.execute("INSERT INTO blocks VALUES ('other_1', ?, NULL)", (OTHER,))

    workers = []
    for n, lang in enumerate(("hi", "ur", "bn"), 1):
        uid = f"user_w{n}"
        con.execute("INSERT INTO users(user_id, phone_hash, role, farm_id, language, consent_at, state, alerts) VALUES (?,?,?,?,?,?,?,1)",
                    (uid, fake_hash(), "worker", FARM, lang, at(today - timedelta(days=90)), "ready"))
        workers.append(uid)
    con.execute("INSERT INTO users(user_id, phone_hash, role, farm_id, language, consent_at, state) VALUES ('user_x1', ?, 'worker', ?, 'ml', ?, 'ready')",
                (fake_hash(), OTHER, at(today - timedelta(days=30))))

    # twelve weeks of readings, salt creeping up, and the advice each one got (example numbers)
    ecs = [4.2, 4.3, 4.1, 4.4, 4.6, 4.5, 4.8, 4.9, 5.1, 5.0, 5.3, 5.4]
    for w, ec in enumerate(ecs):
        d = today - timedelta(days=7 * (len(ecs) - 1 - w))
        uid = workers[w % 3]
        con.execute("INSERT INTO readings(farm_id, user_id, ec_ms_cm, source, confirmed, taken_at, raw_value, raw_unit) VALUES (?,?,?,?,1,?,?,?)",
                    (FARM, uid, ec, "whatsapp", at(d), str(ec), "ds_m"))
        # the advice is the real engine's answer for that reading on this farm (drip, 40 minutes), so the numbers on the
        # dashboard are the ones the bot gives when the same reading is typed to Jamal; week 10 adds a weaker field
        a = pick(FarmWeek(today=d, method="drip", last_reading_ec=ec, last_reading_date=d, usual_minutes=40,
                          stressed_blocks=["demo_3"] if w == 9 else []))
        iso = d.isocalendar()
        con.execute("INSERT INTO advice(farm_id, user_id, week, action_code, params_json, sent_at) VALUES (?,?,?,?,?,?)",
                    (FARM, uid, f"{iso[0]}-W{iso[1]:02d}", a.code, json.dumps(a.__dict__), at(d, 8)))
    con.execute("INSERT INTO readings(farm_id, user_id, ec_ms_cm, source, confirmed, taken_at) VALUES (?, 'user_x1', 3.1, 'whatsapp', 1, ?)", (OTHER, at(today)))

    # weather warnings (example forecast): light rain in two days; and the warnings the workers got last summer
    wet = today + timedelta(days=2)
    summer = [("heat", date(today.year, 8, 12), 47.2), ("animals", date(today.year, 8, 12), 47.2)]
    for kind, d, v in [("rain", wet, 6.0)] + summer:
        con.execute("INSERT INTO hazards VALUES (?,?,?,?,?)", (FARM, kind, d.isoformat(), v, db.now()))
    for uid in workers:
        for kind, d, _ in [("rain", wet, 0)] + summer:
            con.execute("INSERT INTO weather_alerts VALUES (?,?,?,?)", (uid, kind, d.isoformat(), at(min(d, today) - timedelta(days=2))))
    con.commit()

    store.create_owner(con, "demo", password, FARM, "en")
    other_pw = secrets.token_urlsafe(12)
    store.create_owner(con, "other-owner", other_pw, OTHER, "en")
    con.close()
    return {"db": str(path), "demo": password, "other-owner": other_pw}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=str(ROOT / "owner_demo.db"))
    ap.add_argument("--password", default=None, help="the demo owner's password (default: demo; local demos only)")
    a = ap.parse_args()
    out = build(Path(a.db), a.password or "demo")
    print(f"demo database: {out['db']}\nlogin: demo         password: {out['demo']}\nlogin: other-owner  password: {out['other-owner']}  (a second farm, to show the separation)")
