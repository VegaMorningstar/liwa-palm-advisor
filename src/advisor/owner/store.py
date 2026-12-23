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
import math
import secrets
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from advisor import db
from advisor.bot import flows
from advisor.engine import advice as adv

SCHEMA = """
CREATE TABLE IF NOT EXISTS owner_accounts(
  owner_id TEXT PRIMARY KEY, login TEXT UNIQUE, pw_hash TEXT, farm_id TEXT, language TEXT DEFAULT 'en', created_at TEXT);
CREATE TABLE IF NOT EXISTS owner_sessions(token_hash TEXT PRIMARY KEY, owner_id TEXT, expires_at TEXT);
CREATE TABLE IF NOT EXISTS owner_login_fails(login TEXT, at TEXT);
CREATE TABLE IF NOT EXISTS owner_boundaries(farm_id TEXT PRIMARY KEY, ring TEXT, ha REAL, saved_by TEXT, saved_at TEXT);
CREATE TABLE IF NOT EXISTS farm_profile(farm_id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT);
CREATE TABLE IF NOT EXISTS owner_boundary_overlaps(farm_id TEXT, other_farm_id TEXT, ha REAL, at TEXT, PRIMARY KEY(farm_id, other_farm_id));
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
            "fields": [{"field": r["block_id"].split("_")[-1], "weak": bool(r["flagged"]), **_shape(r["geom_wkt"])} for r in fields],
            "boundary": boundary(con, farm_id), "profile": profile(con, farm_id)}


# ---- what the farm holds: palms, other crops, animals, greenhouses and the water system, for the 3D farm ----
# Until the farm's own counts are entered (by our team with the owner), the app shows this example, marked as one.
EXAMPLE_PROFILE = {
    # the counts are the ones the example 3D farm draws (api.counts() in scripts/owner3d/island.js), so what the owner reads is what they see
    "palms": {"count": 190, "producing": 150, "young": 40,
              "varieties": [["Khalas", 70], ["Lulu", 47], ["Khenaizi", 34], ["Barhi", 24], ["Fardh", 15]]},
    "papaya": {"count": 45, "fruiting": 32},
    "vegetables": [["Tomato", 200], ["Bell pepper", 160], ["Aubergine", 120]],
    "greenhouses": [{"crop": "Cucumber", "m2": 240}, {"crop": "Tomato", "m2": 240}, {"crop": "Fig", "m2": 240}],
    "greenhouse_cooling": "fan_pad", "greenhouse_target_c": 27,
    "cows": {"count": 14, "calves": 5}, "goats": {"count": 38, "kids": 9},
    "fodder": {"crop": "Rhodes grass", "ha": 1.6},
    "water": {"wells": 1, "well_depth_m": 60, "pump_kw": 7.5, "ro_m3_day": 50, "tanks": 2, "tank_l": 10000, "reservoir_m3": 450},
    # The season: what the farm records with us at onboarding and as it goes (planting dates, harvest windows, the yield the
    # owner expects, the jobs coming up). Example dates for the 2026-27 winter season, typical of Liwa's calendar: vegetables
    # transplanted Sep-Oct and picked Dec-May, palms pollinated Feb-Mar and picked Jul-Sep. Kept current by profile().
    "season": {
        # Plant counts are the ones the 3D farm draws; yields are typical per-plant figures for the UAE winter season
        # (open field Oct-Apr, cooled greenhouses Sep-May); dates follow the usual Western Region calendar.
        "crops": [
            {"crop": "Tomato", "where": "Greenhouse 2", "plants": 432, "planted": "2026-09-12", "harvest": ["2026-11-25", "2027-05-15"], "kg": 3000},
            {"crop": "Cucumber", "where": "Greenhouse 1", "plants": 432, "cycles": [
                {"planted": "2026-09-20", "harvest": ["2026-11-01", "2027-01-05"], "kg": 1500},
                {"planted": "2027-01-15", "harvest": ["2027-03-01", "2027-05-05"], "kg": 1500}]},
            {"crop": "Aubergine", "where": "Open field", "plants": 120, "planted": "2026-09-25", "harvest": ["2026-11-28", "2027-04-30"], "kg": 360},
            {"crop": "Bell pepper", "where": "Open field", "plants": 160, "planted": "2026-10-10", "harvest": ["2026-12-28", "2027-04-15"], "kg": 290},
            {"crop": "Tomato", "where": "Open field", "plants": 200, "planted": "2026-10-20", "harvest": ["2027-01-10", "2027-04-10"], "kg": 700},
            {"crop": "Fig", "where": "Greenhouse 3", "plants": 32, "planted": "2024-02-20", "harvest": ["2027-05-10", "2027-06-30"], "kg": 190},
            {"crop": "Date palms", "where": "Palm plot", "plants": 150, "pollination": ["2027-02-10", "2027-03-31"], "harvest": ["2027-06-25", "2027-09-30"], "kg": 9000},
            {"crop": "Rhodes grass", "where": "Fodder", "planted": "2025-04-01", "cuts": ["2026-07-08", "2026-08-02", "2026-08-27", "2026-09-22", "2026-10-22", "2026-12-02", "2027-01-20", "2027-03-05", "2027-04-10", "2027-05-10", "2027-06-06"]},
        ],
        "jobs": [
            ["2026-12-28", "Flush the drip lines"], ["2027-01-12", "Change the RO filter cartridges"], ["2027-01-15", "Prune the figs"],
            ["2027-01-25", "Goat kids due (3)"], ["2027-02-18", "Calves due (2)"], ["2027-02-10", "Start pollinating the palms"],
            ["2027-03-01", "Vet visit: vaccinations"],
        ],
        "records": [["Soil test", "2026-10-05"], ["Water lab test", "2026-11-18"], ["Last fodder cut", "2026-12-02"], ["Last harvest of dates", "2026-09-26"]],
    },
}


def _season_now(season: dict, today=None) -> dict:
    """Move the example season by whole years so it is always this season (Jul-Jun), with the calendar unchanged."""
    today = today or datetime.now(ZoneInfo("Asia/Dubai")).date()
    k = (today.year if today.month >= 7 else today.year - 1) - 2026
    if not k:
        return season
    def mv(v):
        if isinstance(v, str) and len(v) == 10 and v[4] == "-" and v[7] == "-":
            return f"{int(v[:4]) + k}{v[4:]}"
        if isinstance(v, list):
            return [mv(x) for x in v]
        if isinstance(v, dict):
            return {a: mv(b) for a, b in v.items()}
        return v
    return mv(season)


def profile(con, farm_id: str) -> dict:
    row = con.execute("SELECT data FROM farm_profile WHERE farm_id=?", (farm_id,)).fetchone()
    return {**json.loads(row["data"]), "example": False} if row else {**EXAMPLE_PROFILE, "season": _season_now(EXAMPLE_PROFILE["season"]), "example": True}


# ---- the farm's boundary, drawn by the owner on the map: the line our monitoring should follow ----
# Kept as [lon, lat] corners. Checked here, not only in the app: inside the Liwa area, 3 to 300 corners, no edge crossing
# another, and a size a farm can have.
LIWA_BOX = (53.0, 22.6, 54.6, 23.6)          # lon/lat around the oasis, a little wider than the satellite map
MAX_CORNERS, MAX_HA = 300, 2000


def _ha(pts: list[list[float]]) -> float:
    la = sum(p[1] for p in pts) / len(pts)
    kx, ky = 111320 * math.cos(math.radians(la)), 110700
    q = [((x - pts[0][0]) * kx, (y - pts[0][1]) * ky) for x, y in pts]
    return abs(sum(q[i][0] * q[(i + 1) % len(q)][1] - q[(i + 1) % len(q)][0] * q[i][1] for i in range(len(q)))) / 2e4


def _crosses(pts: list[list[float]]) -> bool:
    n = len(pts)

    def side(a, b, c):
        v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        return (v > 0) - (v < 0)
    for i in range(n):
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            a, b, c, d = pts[i], pts[i + 1], pts[j], pts[(j + 1) % n]
            if side(a, b, c) != side(a, b, d) and side(c, d, a) != side(c, d, b):
                return True
    return False


def check_ring(ring) -> list[list[float]]:
    """The corners as clean floats, or ValueError with a reason the app can show."""
    if not isinstance(ring, list) or not 3 <= len(ring) <= MAX_CORNERS:
        raise ValueError(f"A boundary needs between 3 and {MAX_CORNERS} corners.")
    pts = []
    for p in ring:
        if not (isinstance(p, list) and len(p) == 2 and all(isinstance(v, (int, float)) and math.isfinite(v) for v in p)):
            raise ValueError("A corner is not a map position.")
        x, y = round(float(p[0]), 7), round(float(p[1]), 7)
        if not (LIWA_BOX[0] <= x <= LIWA_BOX[2] and LIWA_BOX[1] <= y <= LIWA_BOX[3]):
            raise ValueError("The boundary must be in the Liwa area.")
        pts.append([x, y])
    if pts[0] == pts[-1]:
        pts = pts[:-1]
    if len(pts) < 3 or _crosses(pts):
        raise ValueError("Two sides of the boundary cross. Move a corner so the line goes round the farm once.")
    ha = _ha(pts)
    if not 0.05 <= ha <= MAX_HA:
        raise ValueError("That is not the size of a farm. Check the corners.")
    return pts


# Two farms' lines should not cover the same land. Owners do not claim land by drawing, so an overlap is a mistake to check:
# the owner drawing is warned first and may save anyway; then the overlap is recorded for our team, and both dashboards say
# a check is under way. Neither owner is shown the other farm, its name or its line. A sliver along a shared wall is normal
# (corners placed a few metres apart), so overlaps under 0.05 ha or 1% of the farm are not counted.
OVERLAP_MIN_HA, OVERLAP_MIN_SHARE = 0.05, 0.01


class Overlap(ValueError):
    def __init__(self, ha: float):
        self.ha = round(ha, 2)
        super().__init__(f"Your line takes in about {self.ha:g} ha that another farm's owner has already marked as their land. "
                         "Check your corners. If you are sure, save it anyway and our team will look at both lines.")


def _poly(pts: list[list[float]], la: float):
    from shapely.geometry import Polygon
    kx = 111320 * math.cos(math.radians(la))
    return Polygon([(x * kx, y * 110700) for x, y in pts]).buffer(0)


def overlaps(con, farm_id: str, pts: list[list[float]]) -> list[tuple[str, float]]:
    """Other farms whose saved line covers part of this one, with the shared hectares."""
    la, own, out = pts[0][1], None, []
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    for r in con.execute("SELECT farm_id, ring FROM owner_boundaries WHERE farm_id<>?", (farm_id,)):
        other = json.loads(r["ring"])
        ox, oy = [q[0] for q in other], [q[1] for q in other]
        if max(ox) < min(xs) or min(ox) > max(xs) or max(oy) < min(ys) or min(oy) > max(ys):
            continue                       # boxes apart: no need for the full test
        own = own or _poly(pts, la)
        ha = own.intersection(_poly(other, la)).area / 1e4
        if ha >= max(OVERLAP_MIN_HA, OVERLAP_MIN_SHARE * own.area / 1e4):
            out.append((r["farm_id"], ha))
    return out


def boundary(con, farm_id: str) -> dict | None:
    r = con.execute("SELECT ring, ha, saved_at FROM owner_boundaries WHERE farm_id=?", (farm_id,)).fetchone()
    if not r:
        return None
    ov = con.execute("SELECT COALESCE(SUM(ha), 0) FROM owner_boundary_overlaps WHERE farm_id=? OR other_farm_id=?", (farm_id, farm_id)).fetchone()[0]
    return {"ring": json.loads(r["ring"]), "ha": round(r["ha"], 2), "saved": r["saved_at"][:10], "overlap_ha": round(ov, 2)}


def save_boundary(con, farm_id: str, owner_id: str, ring, confirm: bool = False) -> dict:
    pts = check_ring(ring)
    found = overlaps(con, farm_id, pts)
    if found and not confirm:
        raise Overlap(sum(h for _, h in found))
    con.execute("INSERT OR REPLACE INTO owner_boundaries VALUES (?,?,?,?,?)", (farm_id, json.dumps(pts), _ha(pts), owner_id, db.now()))
    # the record for our team: this farm's current overlaps replace any it had before
    con.execute("DELETE FROM owner_boundary_overlaps WHERE farm_id=? OR other_farm_id=?", (farm_id, farm_id))
    con.executemany("INSERT INTO owner_boundary_overlaps VALUES (?,?,?,?)", [(farm_id, o, h, db.now()) for o, h in found])
    con.commit()
    return boundary(con, farm_id)


def clear_boundary(con, farm_id: str) -> None:
    con.execute("DELETE FROM owner_boundaries WHERE farm_id=?", (farm_id,))
    con.execute("DELETE FROM owner_boundary_overlaps WHERE farm_id=? OR other_farm_id=?", (farm_id, farm_id))
    con.commit()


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


def chat_sender(con, owner, lang: str | None = None) -> str:
    """The owner's own seat in the bot, linked to his farm and already joined, so the chat starts where WhatsApp would after joining.
    Keyed like a WhatsApp user, by a salted hash; no contact row, as there is no phone number to keep.
    lang, when the app sends one, is the app's own language: Jamal then answers in it. Only this seat changes, never a worker's."""
    sender = f"owner-app:{owner['owner_id']}"
    h = db.phone_hash(sender)
    if not con.execute("SELECT 1 FROM users WHERE phone_hash=?", (h,)).fetchone():
        con.execute("INSERT INTO users(user_id, phone_hash, role, farm_id, language, consent_at, state, alerts) VALUES (?,?,?,?,?,?,?,1)",
                    (f"user_{owner['owner_id']}", h, "owner", owner["farm_id"], _lang(owner["language"]), db.now(), "ready"))
        con.commit()
    if lang in ("en", "ar"):
        con.execute("UPDATE users SET language=? WHERE phone_hash=? AND language<>?", (_lang(lang), h, _lang(lang)))
        con.commit()
    return sender
