"""Daily job, after the dashboard data is rebuilt: python -m advisor.jobs.alerts [--send]

Without --send it only prints what would go out.
"""
import argparse
import os

from dotenv import load_dotenv

from advisor import alerts, db
from advisor.bot import whatsapp


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--send", action="store_true", help="really send the WhatsApp messages")
    args = ap.parse_args()
    load_dotenv(db.ROOT / ".env")
    con = db.connect()
    alerts.sync(con, alerts.read_blocks())
    template = os.environ.get("WA_ALERT_TEMPLATE")
    for a in alerts.pending(con):
        how = "message" if a.in_window else "skipped: good news waits for the next chat" if a.recovered else "template" if template else "skipped: needs WA_ALERT_TEMPLATE"
        print(f"{a.user_id} {'recovered' if a.recovered else 'ALERT'} field {a.label} [{a.lang}] {how}")
        if not args.send or how.startswith("skipped"):
            continue
        try:
            if a.in_window:
                whatsapp.send(a.phone, {"type": "sticker", "name": "happy.webp" if a.recovered else "careful.webp", "body": "[sticker]"})
                whatsapp.send(a.phone, a.message())
            else:
                whatsapp.send_template(a.phone, template, a.lang, [a.label])
        except Exception as e:  # not marked as sent, so the next run tries again
            print(f"  send failed: {e}")
            continue
        alerts.mark_sent(con, a)


if __name__ == "__main__":
    main()
