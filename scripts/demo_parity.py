"""The website's phone must say exactly what the real bot says. Plays the same conversation through both, in all 11 languages,
and stops at the first message that differs.

    python scripts/demo_parity.py        (needs Google Chrome and a built site)
"""
from __future__ import annotations

import functools
import http.server
import os
import socketserver
import sys
import tempfile
import threading
from datetime import date
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
os.environ.setdefault("PHONE_SALT", "parity")
from advisor import alerts, db  # noqa: E402
from advisor.bot.flows import LANGS, Inbound, handle  # noqa: E402

# "#id" taps a button or a list row, "@" sends a photo, anything else is typed.
TOUR = ["#consent_yes", "hi", "#try_demo", "help", "#role_owner", "#animals_yes", "#demo_read", "#r_yes", "#cmd_why", "#demo_alert", "#cmd_farm", "#cmd_alerts", "#cmd_help",
        "14", "#r_yes", "#cmd_why", "1.5", "#r_yes", "#cmd_why", "#cmd_farm", "what", "STOP"]
TALK = ["#consent_yes", "nonsense", "DEMO1", "#unit_us_cm", "#role_owner", "#animals_yes", "hello", "HELP", "#cmd_read", "5200", "#r_yes", "#cmd_last",
        "#cmd_pest", "brown liquid", "@", "#ph_meter", "@", "#ph_palm", "#cmd_farm", "#cmd_units", "#unit_ppm", "2600", "#r_no", "2600", "#r_yes", "14000", "#unit_us_cm",
        "#r_yes", "0", "what", "#cmd_language", "#alerts_off", "#alerts_on", "STOP"]


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def real(lang: str, talk: list[str]) -> list[list[str]]:
    con = db.connect(tempfile.mktemp(suffix=".db"))
    con.execute("INSERT INTO farms(farm_id, join_code, irrigation_method, usual_minutes, pools, flow_lpm, emitters_per_palm) VALUES ('farm_demo', 'DEMO1', 'drip', 40, 0, ?, 4)", (8 / 60,))
    today = date.today()        # no weather rows: the website's phone has no forecast of its own
    out = []
    for m in talk:
        msg = Inbound(kind="button", id=m[1:]) if m[0] == "#" else Inbound("photo", "", "p1") if m == "@" else Inbound(text=m)
        out.append([(x["name"] if x["type"] == "sticker" else x["body"] + (" | " + ", ".join(f"{i.split(':')[0]}={t}" for i, t in x["buttons"]) if "buttons" in x else "")) for x in handle(con, "+971500000001", msg, today)])
    return out


JS = """(msgs) => { const b = window.__makeBot(); return msgs.map((m) => b.reply(m[0] === '#' ? { id: m.slice(1) } : m === '@' ? { photo: true } : { text: m })
  .map((x) => x.type === 'sticker' ? x.name : x.body + (x.buttons ? ' | ' + x.buttons.map((q) => q[0] + '=' + q[1]).join(', ') : ''))); }"""


def main() -> int:
    alerts.read_blocks = lambda *a: {}
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT / "site")))
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    bad = n = 0
    with sync_playwright() as p:
        page = p.chromium.launch(channel="chrome").new_page()
        page.goto(f"http://127.0.0.1:{srv.server_address[1]}/use/", wait_until="load")
        for lang in LANGS:
            for talk in (TOUR, TALK):
                msgs = ["hi", "#lang_" + lang, *talk]
                for m, a, b in zip(msgs, real(lang, msgs), page.evaluate(JS, msgs)):
                    n += 1
                    if a != b:
                        bad += 1
                        print(f"[{lang}] {m}\n  bot : {a}\n  demo: {b}")
    print(f"{n} replies compared in {len(LANGS)} languages, {bad} differ")
    return int(bad > 0)


if __name__ == "__main__":
    sys.exit(main())
