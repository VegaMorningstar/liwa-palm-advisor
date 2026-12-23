"""Daily job, early morning: python -m advisor.jobs.weather_alerts [--send]

Reads the forecast for every farm with a location and FAO's locust bulletin, keeps the hazards of the next days, and tells
the people who switched alerts on. Also reminds them of the palm check FAO advises every two months. Without --send it only prints what would go out.
"""
import argparse
import os
from datetime import date

from dotenv import load_dotenv

from advisor import alerts, db
from advisor.bot import whatsapp
from advisor.bot.flows import WEATHER_STICKER
from advisor.sources import locust, openmeteo


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--send", action="store_true", help="really send the WhatsApp messages")
    args = ap.parse_args()
    load_dotenv(db.ROOT / ".env")
    con = db.connect()
    today = date.today().isoformat()
    try:
        b = locust.latest()
        print(f"FAO locust bulletin {b.number}: Central Region {b.level}{', names the UAE' if b.names_uae else ''}")
        swarm = b.warn
    except Exception as e:  # no bulletin, no locust warning: never assume one
        print(f"no locust bulletin ({e})")
        swarm = False
    for farm in con.execute("SELECT farm_id, lat, lon, livestock FROM farms WHERE lat IS NOT NULL").fetchall():
        try:
            alerts.sync_weather(con, farm["farm_id"], openmeteo.hours(farm["lat"], farm["lon"]), bool(farm["livestock"]), today, swarm)
        except Exception as e:  # one farm's forecast failing must not stop the others
            print(f"{farm['farm_id']}: no forecast ({e})")
    template = os.environ.get("WA_WEATHER_TEMPLATE")
    for a in alerts.pending_weather(con, today):
        how = "message" if a.in_window else "template" if template else "skipped: needs WA_WEATHER_TEMPLATE"
        print(f"{a.user_id} {a.kind} from {a.day} [{a.lang}] {how}")
        if not args.send or how.startswith("skipped"):
            continue
        try:
            if a.in_window:
                whatsapp.send(a.phone, {"type": "sticker", "name": WEATHER_STICKER.get(a.kind, "careful.webp"), "body": "[sticker]"})
                whatsapp.send(a.phone, a.message())
            else:
                whatsapp.send_template(a.phone, template, a.lang, [a.headline()])
        except Exception as e:  # not marked as sent, so the next run tries again
            print(f"  send failed: {e}")
            continue
        alerts.mark_weather_sent(con, a)


if __name__ == "__main__":
    main()
