"""Satellite flags -> the bot: link farms to dashboard blocks, copy the flags in, and tell the farm once.

The dashboard build (scripts/farmwatch, site/dash/fields.json) says which blocks look weaker than their own past. sync() copies that
into the `stress` table the advice engine reads; pending() lists who has not yet been told. One alert per person per
flag episode: a block that recovers and weakens again is a new episode.

WhatsApp only allows free-form messages within 24 h of the person's last message. Outside that window an approved
template is needed (WA_ALERT_TEMPLATE, one body parameter: the block), and without one the alert is skipped.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from advisor import db
from advisor.bot.flows import LANGS, listenable, short_day, strings
from advisor.constants import C
from advisor.engine import hazards

BLOCKS = db.ROOT / "site" / "dash" / "fields.json"
WINDOW = timedelta(hours=24)
LIWA_TZ = ZoneInfo("Asia/Dubai")     # the forecast's days are Liwa's days (UTC+4, no daylight saving)
FRESH = timedelta(hours=36)          # a hazard from an older forecast run is not sent or shown


def liwa_today() -> date:
    """Today in Liwa. The server may run in another time zone (a laptop in Chicago is 10 hours behind)."""
    return datetime.now(LIWA_TZ).date()


@dataclass
class Alert:
    user_id: str
    phone: str
    block_id: str
    episode: str        # satellite pass on which this flag was first seen
    lang: str
    in_window: bool
    recovered: bool = False     # the good-news message after an alert: the field looks normal again

    @property
    def label(self) -> str:
        return self.block_id.split("_")[-1]

    def message(self) -> dict:
        def body(S: dict) -> str:
            return S["recovered" if self.recovered else "alert"].format(block=self.label)
        m = listenable(body(strings(self.lang)), self.lang, body)
        if not self.recovered:
            m["buttons"].append(("cmd_read", strings(self.lang)["menu"]["read"]))      # the step the alert asks for, one tap away
        return m


def read_blocks(path: Path = BLOCKS) -> dict[str, dict]:
    """Every field on the map, with the bot's simpler status. Only "flag" alerts: a seasonal crop's harvest, or a field that
    lost its green years ago, must not wake anybody up. "gone" still shows as weak when the owner asks."""
    word = {"flag": "flag", "unknown": "unknown", "gone": "gone"}
    out = {}
    meta = Path(path).with_name("meta.json")        # the day of the latest picture, the same for every field
    last = json.loads(meta.read_text("utf-8"))["satellite"]["dates"] if meta.exists() else None
    for f in json.loads(Path(path).read_text("utf-8"))["features"]:
        p = f["properties"]
        out[p["id"]] = {"pass": last, **p, "status": word.get(p["status"], "normal"), "flags": ["ndvi_low"] if p["status"] == "flag" else []}
    return out


def link(con, farm_id: str, block_ids: list[str], blocks: dict[str, dict]) -> None:
    """Say which dashboard blocks belong to a farm. Unknown ids are refused, so a typo cannot silence a farm."""
    unknown = [b for b in block_ids if b not in blocks]
    if unknown:
        raise ValueError(f"not on the dashboard map: {', '.join(unknown)}")
    for b in block_ids:
        con.execute("INSERT OR REPLACE INTO blocks(block_id, farm_id) VALUES (?,?)", (b, farm_id))
    con.commit()


def sync(con, blocks: dict[str, dict]) -> None:
    """Copy flags for linked blocks. A block with no clear picture ("unknown") keeps what was known before."""
    for row in con.execute("SELECT block_id FROM blocks").fetchall():
        p = blocks.get(row["block_id"])
        if not p or p["status"] not in ("normal", "flag"):
            continue
        flagged = int(p["status"] == "flag")
        old = con.execute("SELECT flagged FROM stress WHERE block_id=?", (row["block_id"],)).fetchone()
        if old and old["flagged"] == flagged:
            continue        # same episode: keep its first date
        con.execute("INSERT OR REPLACE INTO stress VALUES (?,?,?,?)",
                    (row["block_id"], flagged, json.dumps(p.get("flags", [])), p["pass"]))
    con.commit()


def pending(con, now: datetime | None = None) -> list[Alert]:
    now = now or datetime.now(UTC)
    rows = con.execute(
        "SELECT u.user_id, u.language, u.last_in_at, c.phone, s.block_id, s.updated_at AS episode"
        " FROM stress s JOIN blocks b USING(block_id) JOIN users u ON u.farm_id=b.farm_id"
        " JOIN contacts c ON c.phone_hash=u.phone_hash"
        " LEFT JOIN alerts a ON a.user_id=u.user_id AND a.block_id=s.block_id AND a.episode=s.updated_at"
        " WHERE s.flagged=1 AND u.alerts=1 AND u.consent_at IS NOT NULL AND u.state!='stopped' AND a.user_id IS NULL"
        " ORDER BY u.user_id, s.block_id").fetchall()
    # Fields that were alerted and look normal again: tell the same people, once.
    back = con.execute(
        "SELECT u.user_id, u.language, u.last_in_at, c.phone, s.block_id, 'ok:' || s.updated_at AS episode"
        " FROM stress s JOIN blocks b USING(block_id) JOIN users u ON u.farm_id=b.farm_id"
        " JOIN contacts c ON c.phone_hash=u.phone_hash"
        " WHERE s.flagged=0 AND u.alerts=1 AND u.consent_at IS NOT NULL AND u.state!='stopped' AND"
        " (SELECT episode FROM alerts a WHERE a.user_id=u.user_id AND a.block_id=s.block_id ORDER BY a.rowid DESC LIMIT 1) NOT LIKE 'ok:%'"
        " ORDER BY u.user_id, s.block_id").fetchall()
    return [Alert(r["user_id"], r["phone"], r["block_id"], r["episode"],
                  r["language"] if r["language"] in LANGS else "en",
                  bool(r["last_in_at"]) and now - datetime.fromisoformat(r["last_in_at"]) < WINDOW,
                  recovered=r["episode"].startswith("ok:"))
            for r in [*rows, *back]]


def mark_sent(con, a: Alert) -> None:
    m = a.message()
    con.execute("INSERT INTO alerts VALUES (?,?,?,?)", (a.user_id, a.block_id, a.episode, db.now()))
    for kind, body in (("buttons", m["body"]), ("speak", json.dumps(m["speak"], ensure_ascii=False))):
        con.execute("INSERT INTO log(user_id, direction, kind, body, at) VALUES (?,?,?,?,?)",
                    (a.user_id, "out", kind, body, db.now()))     # "speak" is what 🔊 Listen reads
    con.commit()


# ---------------------------------------------------------------- weather
REPEAT_DAYS = 7     # the same kind of warning is not sent again within a week: a heatwave is one message, not ten
REPEAT = {"pest": C()["pests"]["palm_check_days"], "locust": 30}     # longer for the palm check reminder and FAO's monthly bulletin


@dataclass
class WeatherAlert:
    user_id: str
    phone: str
    kind: str
    day: str
    value: float
    lang: str
    in_window: bool

    def _body(self, S: dict) -> str:
        return S["w_" + self.kind].format(day=short_day(self.day), v=round(self.value))

    def message(self) -> dict:
        return listenable(self._body(strings(self.lang)), self.lang, self._body)

    def headline(self) -> str:
        return self._body(strings(self.lang)).split("\n")[0]


def sync_weather(con, farm_id: str, hours: list[dict], animals: bool, today: str, locust: bool = False) -> list[hazards.Hazard]:
    """Replace the farm's list of coming hazards with what the newest forecast and locust bulletin say, plus the palm check
    that FAO advises every two months."""
    found = hazards.find(hours, animals, today) + [hazards.Hazard("pest", today, 0)] + ([hazards.Hazard("locust", today, 0)] if locust else [])
    con.execute("DELETE FROM hazards WHERE farm_id=?", (farm_id,))
    con.executemany("INSERT INTO hazards VALUES (?,?,?,?,?)", [(farm_id, h.kind, h.day, h.value, db.now()) for h in found])
    con.commit()
    return found


def pending_weather(con, today: str, now: datetime | None = None) -> list[WeatherAlert]:
    now = now or datetime.now(UTC)
    rows = con.execute(
        "SELECT u.user_id, u.language, u.last_in_at, c.phone, h.kind, h.day, h.value FROM hazards h JOIN users u ON u.farm_id=h.farm_id"
        " JOIN contacts c ON c.phone_hash=u.phone_hash"
        " WHERE h.day>=? AND h.seen_at>=? AND u.alerts=1 AND u.consent_at IS NOT NULL AND u.state!='stopped'"
        " ORDER BY u.user_id, h.day", (today, (now - FRESH).isoformat(timespec="seconds"))).fetchall()
    last = {(r["user_id"], r["kind"]): r["d"] for r in con.execute("SELECT user_id, kind, MAX(day) AS d FROM weather_alerts GROUP BY user_id, kind")}

    def due(r) -> bool:
        before = max(filter(None, (last.get((r["user_id"], k)) for k in ((r["kind"], "animals") if r["kind"] == "heat" else (r["kind"],)))), default=None)
        return not before or (date.fromisoformat(r["day"]) - date.fromisoformat(before)).days >= REPEAT.get(r["kind"], REPEAT_DAYS)
    rows = [r for r in rows if due(r)]
    out = [WeatherAlert(r["user_id"], r["phone"], r["kind"], r["day"], r["value"], r["language"] if r["language"] in LANGS else "en",
                        bool(r["last_in_at"]) and now - datetime.fromisoformat(r["last_in_at"]) < WINDOW) for r in rows]
    # The animal warning already says how hot it gets: one message about the same day is enough.
    hot = {(a.user_id, a.day) for a in out if a.kind == "animals"}
    return [a for a in out if not (a.kind == "heat" and (a.user_id, a.day) in hot)]


def mark_weather_sent(con, a: WeatherAlert) -> None:
    m = a.message()
    con.execute("INSERT OR REPLACE INTO weather_alerts VALUES (?,?,?,?)", (a.user_id, a.kind, a.day, db.now()))
    for kind, body in (("buttons", m["body"]), ("speak", json.dumps(m["speak"], ensure_ascii=False))):
        con.execute("INSERT INTO log(user_id, direction, kind, body, at) VALUES (?,?,?,?,?)", (a.user_id, "out", kind, body, db.now()))
    con.commit()
