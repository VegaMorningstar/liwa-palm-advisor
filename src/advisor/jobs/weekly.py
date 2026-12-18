"""Weekly reminder, run once a day: python -m advisor.jobs.weekly [--send]

"Time for this week's water test", to people whose farm has had no confirmed reading for a week. At most one a week each.
Without --send it only prints what would go out. Outside WhatsApp's 24-hour window it needs an approved template
(WA_REMINDER_TEMPLATE, no parameters). Demo farms are never reminded.
"""
import argparse
import os
from datetime import UTC, datetime, timedelta

from dotenv import load_dotenv

from advisor import db
from advisor.alerts import WINDOW
from advisor.bot import whatsapp
from advisor.bot.flows import LANGS, menu_button, strings
from advisor.constants import C


def pending(con, now: datetime | None = None) -> list[dict]:
    now = now or datetime.now(UTC)
    cut = (now - timedelta(days=C()["design_parameters"]["remind_days"])).isoformat(timespec="seconds")
    rows = con.execute(
        "SELECT u.user_id, u.language, u.last_in_at, c.phone FROM users u JOIN contacts c USING(phone_hash) JOIN farms f USING(farm_id)"
        " WHERE u.consent_at IS NOT NULL AND u.state='ready' AND u.consent_at < ? AND f.demo_of IS NULL"
        " AND NOT EXISTS (SELECT 1 FROM readings r WHERE r.farm_id=u.farm_id AND r.confirmed=1 AND r.taken_at >= ?)"
        " AND NOT EXISTS (SELECT 1 FROM weather_alerts w WHERE w.user_id=u.user_id AND w.kind='remind' AND w.sent_at >= ?)", (cut, cut, cut)).fetchall()
    return [{"user_id": r["user_id"], "phone": r["phone"], "lang": r["language"] if r["language"] in LANGS else "en",
             "in_window": bool(r["last_in_at"]) and now - datetime.fromisoformat(r["last_in_at"]) < WINDOW} for r in rows]


def message(lang: str) -> dict:
    S = strings(lang)
    return {"type": "buttons", "body": S["remind"], "buttons": [menu_button(S)]}


def mark_sent(con, user_id: str) -> None:
    con.execute("INSERT OR REPLACE INTO weather_alerts VALUES (?,?,?,?)", (user_id, "remind", db.now()[:10], db.now()))
    con.commit()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--send", action="store_true", help="really send the WhatsApp messages")
    args = ap.parse_args()
    load_dotenv(db.ROOT / ".env")
    con, template = db.connect(), os.environ.get("WA_REMINDER_TEMPLATE")
    for a in pending(con):
        how = "message" if a["in_window"] else "template" if template else "skipped: needs WA_REMINDER_TEMPLATE"
        print(f"{a['user_id']} [{a['lang']}] {how}")
        if not args.send or how.startswith("skipped"):
            continue
        try:
            if a["in_window"]:
                whatsapp.send(a["phone"], message(a["lang"]))
            else:
                whatsapp.send_template(a["phone"], template, a["lang"], [])
        except Exception as e:  # not marked as sent, so the next run tries again
            print(f"  send failed: {e}")
            continue
        mark_sent(con, a["user_id"])


if __name__ == "__main__":
    main()
