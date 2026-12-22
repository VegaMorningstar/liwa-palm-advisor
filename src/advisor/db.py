"""SQLite storage (BUILD_SPEC 4.2, plus field tests and soil tests).

Phone numbers are stored only as a salted hash. The raw number needed to send a
reply lives in the separate `contacts` table, which is never exported.
"""
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import threading
from datetime import UTC, datetime
from pathlib import Path

# The one lock on the shared connection: the bot and the owner app answer requests on several threads,
# and sqlite3 fails ("bad parameter or other API misuse") when two threads use one connection at once.
TURN = threading.RLock()

ROOT = Path(__file__).resolve().parents[2]

SCHEMA = """
CREATE TABLE IF NOT EXISTS farms(
  farm_id TEXT PRIMARY KEY, join_code TEXT UNIQUE, irrigation_method TEXT, typical_irrigation TEXT,
  usual_minutes REAL, pools INTEGER, flow_lpm REAL, emitters_per_palm INTEGER, meter_unit TEXT,
  lat REAL, lon REAL, area_id TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS users(
  user_id TEXT PRIMARY KEY, phone_hash TEXT UNIQUE, role TEXT DEFAULT 'worker', farm_id TEXT,
  language TEXT, consent_at TEXT, state TEXT DEFAULT 'new', state_json TEXT DEFAULT '{}', last_in_at TEXT);
CREATE TABLE IF NOT EXISTS contacts(phone_hash TEXT PRIMARY KEY, phone TEXT);
CREATE TABLE IF NOT EXISTS blocks(block_id TEXT PRIMARY KEY, farm_id TEXT, geom_wkt TEXT);
CREATE TABLE IF NOT EXISTS readings(
  id INTEGER PRIMARY KEY, farm_id TEXT, user_id TEXT, ec_ms_cm REAL, source TEXT,
  confirmed INTEGER, taken_at TEXT, raw_value TEXT, raw_unit TEXT);
CREATE TABLE IF NOT EXISTS soil_tests(
  id INTEGER PRIMARY KEY, farm_id TEXT, user_id TEXT, depth TEXT, ec_1to1 REAL, confirmed INTEGER, taken_at TEXT);
CREATE TABLE IF NOT EXISTS field_tests(
  id INTEGER PRIMARY KEY, farm_id TEXT, kind TEXT, values_json TEXT, result_json TEXT, taken_at TEXT);
CREATE TABLE IF NOT EXISTS weather(farm_id TEXT, date TEXT, et0_mm REAL, tmax_c REAL, wind_max REAL,
  PRIMARY KEY(farm_id, date));
CREATE TABLE IF NOT EXISTS sat_obs(block_id TEXT, date TEXT, savi REAL, n_pixels INTEGER, cloud_free_pct REAL,
  PRIMARY KEY(block_id, date));
CREATE TABLE IF NOT EXISTS stress(block_id TEXT PRIMARY KEY, flagged INTEGER, reason_json TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS alerts(user_id TEXT, block_id TEXT, episode TEXT, sent_at TEXT,
  PRIMARY KEY(user_id, block_id, episode));
CREATE TABLE IF NOT EXISTS hazards(farm_id TEXT, kind TEXT, day TEXT, value REAL, seen_at TEXT, PRIMARY KEY(farm_id, kind));
CREATE TABLE IF NOT EXISTS pest_reports(id INTEGER PRIMARY KEY, farm_id TEXT, user_id TEXT, photo TEXT, note TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS weather_alerts(user_id TEXT, kind TEXT, day TEXT, sent_at TEXT, PRIMARY KEY(user_id, kind, day));
CREATE TABLE IF NOT EXISTS advice(
  id INTEGER PRIMARY KEY, farm_id TEXT, user_id TEXT, week TEXT, action_code TEXT, params_json TEXT,
  sent_at TEXT, followed TEXT);
CREATE TABLE IF NOT EXISTS feedback(id INTEGER PRIMARY KEY, farm_id TEXT, text TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY, user_id TEXT, direction TEXT, kind TEXT, body TEXT, at TEXT);
"""
# Columns added after the first databases were made: (table, column, type). connect() adds any that are missing.
ADDED = [("farms", "boundary", "TEXT"),           # the farm's own line, drawn on the website map (boundary.py)
         ("farms", "boundary_at", "TEXT"),
         ("farms", "demo_of", "TEXT"),            # a private copy of the demo farm, made for one person trying the bot
         ("farms", "livestock", "INTEGER"),       # 1: keeps sheep, goats or camels, so heat warnings for animals
         ("users", "alerts", "INTEGER"),          # 1: wants satellite alerts (asked when joining, or ALERTS)
         ("users", "pending_field", "TEXT"),       # field tapped on the website map before joining
         ("farms", "meter_unit", "TEXT"),          # ds_m | us_cm | ppm, picked when joining (15 Dec 2026)
         ("readings", "raw_value", "TEXT"),        # the number as the farmer sent it ...
         ("readings", "raw_unit", "TEXT")]         # ... and its unit; ec_ms_cm is always the dS/m value


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def connect(path: str | os.PathLike | None = None) -> sqlite3.Connection:
    path = path or os.environ.get("ADVISOR_DB", ROOT / "advisor.db")
    con = sqlite3.connect(path, check_same_thread=False)
    con.row_factory = sqlite3.Row
    con.executescript(SCHEMA)
    for table, col, kind in ADDED:
        if col not in {r[1] for r in con.execute(f"PRAGMA table_info({table})")}:
            con.execute(f"ALTER TABLE {table} ADD COLUMN {col} {kind}")
    con.commit()
    return con


def ensure_demo(con) -> None:
    """The demo farm behind DEMO1 (the same numbers as on the website), so the bot always has something to try. Example values,
    at the public centre of the Liwa oasis for the weather; an existing DEMO1 is left as it is."""
    con.execute("INSERT OR IGNORE INTO farms(farm_id, join_code, irrigation_method, usual_minutes, pools, flow_lpm, emitters_per_palm, lat, lon, created_at)"
                " VALUES ('farm_demo', 'DEMO1', 'drip', 40, 0, ?, 4, 23.13, 53.78, ?)", (8 / 60, now()))
    con.commit()


def phone_hash(phone: str) -> str:
    salt = os.environ.get("PHONE_SALT")
    if not salt:
        raise RuntimeError("PHONE_SALT is not set (see .env.example)")
    digits = "".join(ch for ch in phone if ch.isdigit())
    return hashlib.sha256((salt + digits).encode()).hexdigest()


def user_for(con, phone: str) -> sqlite3.Row:
    h = phone_hash(phone)
    row = con.execute("SELECT * FROM users WHERE phone_hash=?", (h,)).fetchone()
    if row:
        return row
    n = con.execute("SELECT COUNT(*) FROM users").fetchone()[0] + 1
    uid = f"user_{n:03d}"
    con.execute("INSERT INTO users(user_id, phone_hash) VALUES (?,?)", (uid, h))
    con.execute("INSERT OR REPLACE INTO contacts VALUES (?,?)", (h, phone))
    con.commit()
    return con.execute("SELECT * FROM users WHERE user_id=?", (uid,)).fetchone()


def set_state(con, user_id: str, state: str, data: dict | None = None) -> None:
    con.execute("UPDATE users SET state=?, state_json=? WHERE user_id=?", (state, json.dumps(data or {}), user_id))
    con.commit()


def forget(con, user_id: str) -> None:
    """STOP: delete the contact and the user's identity; readings stay, anonymised."""
    row = con.execute("SELECT phone_hash FROM users WHERE user_id=?", (user_id,)).fetchone()
    if row:
        mine = [r["farm_id"] for r in con.execute("SELECT farm_id FROM farms WHERE farm_id=? AND demo_of IS NOT NULL", (f"demo_{user_id}",))]
        for farm in mine:       # a demo farm is nobody's record: remove all of it
            for table in ("readings", "advice", "blocks", "soil_tests", "field_tests", "feedback", "pest_reports", "hazards", "farms"):
                con.execute(f"DELETE FROM {table} WHERE farm_id=?", (farm,))
        con.execute("DELETE FROM contacts WHERE phone_hash=?", (row["phone_hash"],))
        con.execute("UPDATE users SET phone_hash=NULL, state='stopped', consent_at=NULL WHERE user_id=?", (user_id,))
        con.commit()
