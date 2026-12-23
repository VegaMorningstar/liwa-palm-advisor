"""Owner accounts, sessions and the farm data an owner may see.

Privacy rules (kept in code, see PRIVACY in __init__):
- An owner account is a login name and a password hash. No name, email, phone or ID number.
- Every query below takes the owner's own farm_id, taken from the session, never from the request.
- Nothing returned to an owner names a worker or carries a phone number: a message carries a role at most.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import secrets
from datetime import UTC, date, datetime, timedelta

from zoneinfo import ZoneInfo

from advisor import db
from advisor.bot import flows
from advisor.engine import advice as adv

SCHEMA = """
CREATE TABLE IF NOT EXISTS owner_accounts(
  owner_id TEXT PRIMARY KEY, login TEXT UNIQUE, pw_hash TEXT, farm_id TEXT, language TEXT DEFAULT 'en', created_at TEXT);
CREATE TABLE IF NOT EXISTS owner_sessions(token_hash TEXT PRIMARY KEY, owner_id TEXT, expires_at TEXT);
CREATE TABLE IF NOT EXISTS owner_login_fails(login TEXT, at TEXT);
"""
SESSION_HOURS = 12
MAX_FAILS, FAIL_WINDOW_MIN = 5, 15        # five wrong passwords for one login name lock it for 15 minutes
WEATHER_KINDS = ("heat", "animals", "rain", "locust", "pest")


def setup(con) -> None:
    con.executescript(SCHEMA)
    con.commit()


# ---------- passwords and sessions ----------
def hash_password(pw: str) -> str:
    salt = secrets.token_bytes(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt${salt.hex()}${h.hex()}"


def check_password(pw: str, stored: str) -> bool:
    try:
        _, salt, h = stored.split("$")
        got = hashlib.scrypt(pw.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1, dklen=32)
    except (ValueError, AttributeError):
        return False
    return hmac.compare_digest(got.hex(), h)


def create_owner(con, login: str, password: str, farm_id: str, language: str = "en") -> str:
    setup(con)
    n = con.execute("SELECT COUNT(*) FROM owner_accounts").fetchone()[0] + 1
    oid = f"owner_{n:03d}"
    con.execute("INSERT INTO owner_accounts VALUES (?,?,?,?,?,?)", (oid, login.strip().lower(), hash_password(password), farm_id, language, db.now()))
    con.commit()
    return oid


def _tok(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def locked(con, login: str) -> bool:
    since = (datetime.now(UTC) - timedelta(minutes=FAIL_WINDOW_MIN)).isoformat(timespec="seconds")
    return con.execute("SELECT COUNT(*) FROM owner_login_fails WHERE login=? AND at>=?", (login, since)).fetchone()[0] >= MAX_FAILS


def login(con, name: str, password: str) -> str | None:
    """A new session token, or None. The same answer for a wrong name and a wrong password."""
    name = (name or "").strip().lower()
    if not name or locked(con, name):
        return None
    row = con.execute("SELECT * FROM owner_accounts WHERE login=?", (name,)).fetchone()
    if not row or not check_password(password or "", row["pw_hash"]):
        con.execute("INSERT INTO owner_login_fails VALUES (?,?)", (name, db.now()))
        con.commit()
        return None
    con.execute("DELETE FROM owner_login_fails WHERE login=?", (name,))
    token = secrets.token_urlsafe(32)
    exp = (datetime.now(UTC) + timedelta(hours=SESSION_HOURS)).isoformat(timespec="seconds")
    con.execute("INSERT INTO owner_sessions VALUES (?,?,?)", (_tok(token), row["owner_id"], exp))
    con.commit()
    return token


def owner_for(con, token: str | None):
    if not token:
        return None
    row = con.execute("SELECT a.* FROM owner_sessions s JOIN owner_accounts a USING(owner_id) WHERE s.token_hash=? AND s.expires_at>?",
                      (_tok(token), db.now())).fetchone()
    return row


def logout(con, token: str | None) -> None:
    if token:
        con.execute("DELETE FROM owner_sessions WHERE token_hash=?", (_tok(token),))
        con.commit()


# ---------- what the owner sees: his own farm only ----------
def _lang(lang: str) -> str:
    return lang if (flows.I18N / f"{lang}.json").is_file() else "en"


def farm(con, farm_id: str) -> dict:
    f = con.execute("SELECT * FROM farms WHERE farm_id=?", (farm_id,)).fetchone()
    roles = dict(con.execute("SELECT role, COUNT(*) FROM users WHERE farm_id=? AND consent_at IS NOT NULL GROUP BY role", (farm_id,)).fetchall())
    reads = con.execute("SELECT ec_ms_cm, taken_at FROM readings WHERE farm_id=? AND confirmed=1 ORDER BY taken_at DESC LIMIT 26", (farm_id,)).fetchall()
    fields = con.execute("SELECT b.block_id, b.geom_wkt, COALESCE(s.flagged, 0) AS flagged FROM blocks b LEFT JOIN stress s USING(block_id) WHERE b.farm_id=? ORDER BY b.block_id",
                         (farm_id,)).fetchall()
    return {"farm": f["farm_id"].replace("farm_", "") if f else farm_id,
            "method": f["irrigation_method"] if f else None, "usual_minutes": f["usual_minutes"] if f else None,
            "meter_unit": (f["meter_unit"] or "ds_m") if f else None, "livestock": bool(f["livestock"]) if f else False,
            "people": {"workers": roles.get("worker", 0), "owners": roles.get("owner", 0)},
            "readings": [{"ec": r["ec_ms_cm"], "date": r["taken_at"][:10]} for r in reversed(reads)],
            "fields": [{"field": r["block_id"].split("_")[-1], "weak": bool(r["flagged"]), **_shape(r["geom_wkt"])} for r in fields]}


def _shape(g: str | None) -> dict:
    """A field's outline (GeoJSON) and its public satellite numbers, when the block has them."""
    if not g or not g.lstrip().startswith("{"):
        return {}
    d = json.loads(g)
    out = {k: d.get(k) for k in ("geometry", "ha", "yr", "trend", "status", "risk", "hot", "gi", "loss", "k") if d.get(k) is not None}
    if d.get("src"):
        out["area"] = d["src"]          # the public planted area it sits on (open data), so its satellite history can be shown
    return out


def advice(con, farm_id: str, lang: str, limit: int = 30) -> list[dict]:
    """The watering advice the farm's workers (and the owner) were given, newest first, in the owner's language."""
    S, f = flows.strings(_lang(lang)), con.execute("SELECT * FROM farms WHERE farm_id=?", (farm_id,)).fetchone()
    # which worker got each message: "Worker 1, 2, 3" in the order they joined, with the language they read. No name or number:
    # the app keeps none, and the owner knows his workers by language and by who reads the meter.
    num = {r["user_id"]: (i, r["language"]) for i, r in enumerate(con.execute(
        "SELECT user_id, language FROM users WHERE farm_id=? AND role='worker' ORDER BY consent_at, user_id", (farm_id,)), 1)}
    out = []
    for r in con.execute("SELECT a.week, a.action_code, a.params_json, a.sent_at, a.user_id, u.role FROM advice a LEFT JOIN users u USING(user_id)"
                         " WHERE a.farm_id=? ORDER BY a.sent_at DESC LIMIT ?", (farm_id, limit)):
        try:
            a = adv.Advice(**json.loads(r["params_json"]))
            msg = flows.render_advice(a, S, f)
        except (TypeError, KeyError, ValueError):
            msg = r["action_code"]
        w = num.get(r["user_id"])
        out.append({"week": r["week"], "date": r["sent_at"][:10], "to": r["role"] or "worker", "code": r["action_code"], "text": msg,
                    "worker": w[0] if w else None, "reads": w[1] if w else None})
    return out


def alerts(con, farm_id: str, lang: str) -> dict:
    """Weather warnings: what is coming for this farm, and what the farm's people were sent."""
    S = flows.strings(_lang(lang))
    val = {(r["kind"], r["day"]): r["value"] for r in con.execute("SELECT kind, day, value FROM hazards WHERE farm_id=?", (farm_id,))}
    def text(k, d):          # the warning as the workers got it; None when its forecast value is no longer kept
        v = val.get((k, d))
        return S["w_" + k].format(day=flows.short_day(d), v=round(v)) if v is not None and ("w_" + k) in S else None
    coming = [{"kind": k, "day": d, "text": text(k, d)} for (k, d) in sorted(val, key=lambda x: x[1])
              if k in WEATHER_KINDS and d >= datetime.now(ZoneInfo("Asia/Dubai")).date().isoformat()]   # Liwa's date, not the server's
    sent = []
    for r in con.execute("SELECT w.kind, w.day, MIN(w.sent_at) AS sent_at, COUNT(DISTINCT w.user_id) AS people FROM weather_alerts w"
                         " JOIN users u USING(user_id) WHERE u.farm_id=? GROUP BY w.kind, w.day ORDER BY w.day DESC LIMIT 30", (farm_id,)):
        if r["kind"] in WEATHER_KINDS:
            sent.append({"kind": r["kind"], "day": r["day"], "sent": r["sent_at"][:10], "people": r["people"], "text": text(r["kind"], r["day"])})
    return {"coming": coming, "sent": sent}


def chat_sender(con, owner) -> str:
    """The owner's own seat in the bot, linked to his farm and already joined, so the chat starts where WhatsApp would after joining.
    Keyed like a WhatsApp user, by a salted hash; no contact row, as there is no phone number to keep."""
    sender = f"owner-app:{owner['owner_id']}"
    h = db.phone_hash(sender)
    if not con.execute("SELECT 1 FROM users WHERE phone_hash=?", (h,)).fetchone():
        con.execute("INSERT INTO users(user_id, phone_hash, role, farm_id, language, consent_at, state, alerts) VALUES (?,?,?,?,?,?,?,1)",
                    (f"user_{owner['owner_id']}", h, "owner", owner["farm_id"], _lang(owner["language"]), db.now(), "ready"))
        con.commit()
    return sender
