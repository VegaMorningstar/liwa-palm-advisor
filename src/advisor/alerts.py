"""Satellite flags -> the bot: link farms to dashboard blocks, copy the flags in, and tell the farm once.

The dashboard build (site/dash/blocks.json) says which blocks look weaker than their own past. sync() copies that
into the `stress` table the advice engine reads; pending() lists who has not yet been told. One alert per person per
flag episode: a block that recovers and weakens again is a new episode.

WhatsApp only allows free-form messages within 24 h of the person's last message. Outside that window an approved
template is needed (WA_ALERT_TEMPLATE, one body parameter: the block), and without one the alert is skipped.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from advisor import db
from advisor.bot.flows import LANGS, listenable, strings

BLOCKS = db.ROOT / "site" / "dash" / "blocks.json"
WINDOW = timedelta(hours=24)


@dataclass
class Alert:
    user_id: str
    phone: str
    block_id: str
    episode: str        # satellite pass on which this flag was first seen
    lang: str
    in_window: bool

    @property
    def label(self) -> str:
        return self.block_id.split("_")[-1]

    def message(self) -> dict:
        def body(S: dict) -> str:
            return S["alert"].format(block=self.label)
        return listenable(body(strings(self.lang)), self.lang, body)


def read_blocks(path: Path = BLOCKS) -> dict[str, dict]:
    features = json.loads(Path(path).read_text("utf-8"))["features"]
    return {f["properties"]["id"]: f["properties"] for f in features}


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
        " WHERE s.flagged=1 AND u.consent_at IS NOT NULL AND u.state!='stopped' AND a.user_id IS NULL"
        " ORDER BY u.user_id, s.block_id").fetchall()
    return [Alert(r["user_id"], r["phone"], r["block_id"], r["episode"],
                  r["language"] if r["language"] in LANGS else "en",
                  bool(r["last_in_at"]) and now - datetime.fromisoformat(r["last_in_at"]) < WINDOW)
            for r in rows]


def mark_sent(con, a: Alert) -> None:
    m = a.message()
    con.execute("INSERT INTO alerts VALUES (?,?,?,?)", (a.user_id, a.block_id, a.episode, db.now()))
    for kind, body in (("buttons", m["body"]), ("speak", json.dumps(m["speak"], ensure_ascii=False))):
        con.execute("INSERT INTO log(user_id, direction, kind, body, at) VALUES (?,?,?,?,?)",
                    (a.user_id, "out", kind, body, db.now()))     # "speak" is what 🔊 Listen reads
    con.commit()
