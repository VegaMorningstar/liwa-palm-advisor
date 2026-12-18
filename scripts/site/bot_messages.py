"""Every message the WhatsApp bot can send, for the "messages you might get" section of the Use page.

Nothing here is written by hand: each conversation is played through the real bot (advisor.bot.flows.handle), and the messages it
sends on its own come from the same code the daily and weekly jobs use. The result, one file per bot language, is
site/assets/bot/msgs-<lang>.json. check() fails if any message in the bot's catalogue (src/advisor/i18n/en.json) is shown nowhere.

    python scripts/site/bot_messages.py          (build_site.py runs it too)
"""
from __future__ import annotations

import json
import os
import re
import sys
import tempfile
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src"))
os.environ.setdefault("PHONE_SALT", "site-catalogue")
from advisor import alerts, db  # noqa: E402
from advisor.bot import flows  # noqa: E402
from advisor.bot.flows import LANGS, Inbound, handle, strings  # noqa: E402
from advisor.engine import advice as adv  # noqa: E402
from advisor.jobs import weekly  # noqa: E402

OUT = ROOT / "site" / "assets" / "bot"
TODAY = date(2026, 12, 18)
PHONE = "+971500000001"
RTL = {"ar", "ur", "ps"}
FIELDS = {k: {"id": k, "status": v, "pass": "2026-12-13"} for k, v in (("f2426", "flag"), ("f3284", "normal"), ("f3349", "normal"))}
# In the catalogue but never sent: the bot now asks for the meter unit instead (parse.py still names the case).
NOT_SENT = {"maybe_decimal"}
SQUARE = [(53.73, 23.125), (53.733, 23.125), (53.733, 23.128), (53.73, 23.128)]

# Each group is one part of the conversation. Each path is played on a fresh copy of the bot: "setup" is sent first and not shown,
# then "talk" is shown. "#id" taps a button or list row, "@" sends a photo, "~" a voice note, "?" a sticker; anything else is typed.
HELLO = ["hi", "#lang_{L}", "#consent_yes"]
JOINED = HELLO + ["LIWA7", "#unit_ds_m", "#role_worker"]
OWNER = HELLO + ["LIWA7", "#unit_ds_m", "#role_owner", "#animals_no"]
GROUPS = [
    ("start", [("main", [], ["hi", "#lang_{L}", "#consent_yes"]),
               ("no", ["hi", "#lang_{L}"], ["#consent_no"])]),
    ("demo", [("main", HELLO, ["#try_demo", "#role_owner", "#animals_no", "#demo_read", "#r_yes", "#cmd_why", "#demo_alert"])]),
    ("join", [("main", HELLO, ["NEW8", "#method_drip", "40", "#pools_no", "#unit_ds_m", "#role_owner", "#animals_yes"]),
              ("badcode", HELLO, ["LIWA0"]),
              ("badmin", HELLO + ["NEW8", "#method_drip"], ["forty"])]),
    ("read", [("main", JOINED, ["6.2", "#r_yes", "#cmd_why"]),
              ("wrong", JOINED, ["6.2", "#r_no", "6.3", "#r_yes"]),
              ("unit", JOINED, ["5200", "#unit_us_cm", "#r_yes"]),
              ("low", JOINED + ["#cmd_units", "#unit_us_cm"], ["2"]),
              ("odd", JOINED, ["abc", "0", "123456789012", "@", "#ph_meter", "~"]),
              ("nounit", JOINED + ["!nounit"], ["6.2", "abc", "#unit_ds_m", "#r_yes"])]),
    ("why", [("trend", JOINED + ["4.1", "#r_yes", "5.0", "#r_yes"], ["6.2", "#r_yes", "#cmd_farm"]),
             ("down", JOINED + ["6.2", "#r_yes", "5.0", "#r_yes"], ["4.1", "#r_yes", "#cmd_farm"]),
             ("flat", JOINED + ["4.1", "#r_yes", "4.1", "#r_yes"], ["4.1", "#r_yes", "#cmd_farm"]),
             ("new", JOINED, ["#cmd_farm", "4.1", "#r_yes", "#cmd_farm"])]),
    ("own", []),            # messages the bot sends by itself: see own()
    ("tests", [("flow", JOINED, ["#cmd_flow", "1 600", "4"]),
               ("fast", JOINED, ["#cmd_flow", "1 30"]),
               ("even", JOINED, ["#cmd_even", "30 31 30 32", "#cmd_even", "30 38 30 44", "#cmd_even", "30 32 29 55"]),
               ("soil", JOINED, ["#cmd_soil", "2.1", "3.4"]),
               ("cancel", JOINED, ["#cmd_flow", "abc", "CANCEL"])]),
    ("pest", [("main", JOINED, ["#cmd_pest", "@"]),
              ("photo", JOINED, ["@", "#ph_palm"])]),
    ("menu", [("main", OWNER, ["hello", "HELP", "#cmd_last", "#cmd_alerts", "#alerts_off", "#cmd_alerts", "#alerts_on"]),
              ("change", JOINED, ["#cmd_units", "#unit_ppm", "#cmd_language", "#lang_{L}"]),
              ("map", OWNER, ["FIELD f2426 f3284\nBOUNDARY {B}", "FIELD f9999", "FIELD f3349", "FIELD f2426\nBOUNDARY 1kbs.2et0_1kbs.2et0_1kbs.2et0"]),
              ("other", JOINED, ["thanks", "#old_thing", "?", "STOP"])]),
]


def _code(pts) -> str:
    """The same short code the website map sends (site/assets/dash/draw.js)."""
    b36 = lambda n: (b36(n // 36) if n >= 36 else "") + "0123456789abcdefghijklmnopqrstuvwxyz"[n % 36]
    return "_".join(f"{b36(round((x - 53) * 1e5))}.{b36(round((y - 22) * 1e5))}" for x, y in pts)


def _farms(con) -> None:
    con.execute("INSERT INTO farms(farm_id, join_code, irrigation_method, usual_minutes, pools, flow_lpm, emitters_per_palm) VALUES ('farm_liwa7', 'LIWA7', 'drip', 40, 0, ?, 4)", (8 / 60,))
    con.execute("INSERT INTO farms(farm_id, join_code) VALUES ('farm_new8', 'NEW8')")
    con.execute("INSERT INTO blocks(block_id, farm_id) VALUES ('f3349', 'farm_new8')")      # a field another farm already has
    db.ensure_demo(con)


def _msg(m: str, lang: str) -> Inbound:
    m = m.replace("{L}", lang).replace("{B}", _code(SQUARE))
    if m[0] == "#":
        return Inbound(kind="button", id=m[1:])
    return {"@": Inbound("photo", "", "p1"), "~": Inbound("voice"), "?": Inbound("other")}.get(m, Inbound(text=m))


def bubble(x: dict) -> dict | None:
    if x["type"] in ("sticker", "audio"):
        return None
    b = {"who": "bot", "body": x.get("body", "")}
    btn = [t for i, t in x.get("buttons", []) if not i.startswith("listen")]
    if btn:
        b["buttons"] = btn
    if any(i.startswith("listen") for i, _ in x.get("buttons", [])):
        b["voice"] = True
    if x["type"] == "list":
        b["list"], b["button"] = [t for _, t in x["rows"]], x.get("button", "")
    return b


def play(lang: str, setup: list[str], talk: list[str]) -> list[dict]:
    con = db.connect(tempfile.mktemp(suffix=".db"))
    _farms(con)
    labels: dict[str, str] = {}
    out = []
    for i, m in enumerate(setup + talk):
        if m == "!nounit":          # a farm that joined before the bot asked for the meter unit
            con.execute("UPDATE farms SET meter_unit=NULL")
            continue
        msg = _msg(m, lang)
        if i >= len(setup):
            if msg.kind == "button":
                out.append({"who": "you", "tap": labels.get(msg.id, msg.id)})
            elif msg.kind in ("photo", "voice", "other"):
                out.append({"who": "you", "media": msg.kind})
            else:
                out.append({"who": "you", "text": msg.text})
        if m == "#old_thing":       # a button from an old message: the bot has never seen it
            labels.clear()
        replies = handle(con, PHONE, msg, TODAY)
        for x in replies:
            labels.update({i: t for i, t in x.get("buttons", [])} | {i: t for i, t in x.get("rows", [])})
        if i >= len(setup):
            out += [b for b in map(bubble, replies) if b]
    return out


def weekly_advice(lang: str) -> list[dict]:
    """The nine weekly actions, in the bot's order, each with its "Why?" answer, from the engine itself."""
    base = dict(today=TODAY, method="drip", last_reading_date=TODAY, usual_minutes=40, flow_lpm=8 / 60, emitters_per_palm=4)
    cases = [("m1", dict(last_reading_ec=None, last_reading_date=None)), ("m2", dict(last_reading_ec=14)),
             ("m3", dict(last_reading_ec=6.2, stressed_blocks=["p_f2426"])), ("m4", dict(last_reading_ec=1.5, stressed_blocks=["p_f2426"])),
             ("m5b", dict(last_reading_ec=6.2, pools=True)), ("m5", dict(last_reading_ec=6.2, tmax_week=44, etc_this=8.2, etc_last=6.4)),
             ("m6", dict(last_reading_ec=1.5, etc_this=8.2, etc_last=6.4)), ("m7", dict(last_reading_ec=1.5, etc_this=5.1, etc_last=6.4)),
             ("m8", dict(last_reading_ec=1.5))]
    farm = {"usual_minutes": 40}
    out = []
    for key, c in cases:
        a = adv.pick(adv.FarmWeek(**{**base, **c}))
        m = [bubble(flows.advice_message(a, lang, farm))]
        if a.code != "ASK_READING":
            m.append(bubble(flows.why_message(a, lang)))
        out.append({"id": key, "code": a.code, "msgs": m})
    return out


def own(lang: str) -> list[dict]:
    """What the bot sends without being asked: the weekly reminder, satellite alerts, weather warnings, and the follow-up question."""
    S = strings(lang)
    A = lambda **k: alerts.Alert(user_id="u", phone=PHONE, block_id="p_f2426", episode="e", lang=lang, in_window=True, **k)
    W = lambda kind, v: alerts.WeatherAlert(user_id="u", phone=PHONE, kind=kind, day="2026-07-18", value=v, lang=lang, in_window=True)
    paths = [("remind", [bubble(weekly.message(lang))]),
             ("alert", [bubble(A().message())]), ("recovered", [bubble(A(recovered=True).message())]),
             ("heat", [bubble(W("heat", 48).message())]), ("animals", [bubble(W("animals", 46).message())]),
             ("rain", [bubble(W("rain", 12).message())]), ("palmcheck", [bubble(W("pest", 0).message())]),
             ("locust", [bubble(W("locust", 0).message())])]
    # the follow-up question: a week after an action, the next reading brings "Did you try last week's advice?"
    con = db.connect(tempfile.mktemp(suffix=".db"))
    _farms(con)
    for m in JOINED + ["6.2", "#r_yes"]:
        handle(con, PHONE, _msg(m, lang), TODAY)
    talk = []
    for answer in ("#f_yes", "#f_prob"):
        con.execute("UPDATE advice SET sent_at=?, followed=NULL", ((datetime.now(UTC) - timedelta(days=8)).isoformat(),))
        for m in ("6.2", "#r_yes"):
            r = handle(con, PHONE, _msg(m, lang), TODAY)
            talk += [{"who": "you", "text": m} if m[0] != "#" else {"who": "you", "tap": S["yes"]}] + [b for b in map(bubble, r) if b]
        talk.append({"who": "you", "tap": S["fyes"] if answer == "#f_yes" else S["fprob"]})
        talk += [b for b in map(bubble, handle(con, PHONE, _msg(answer, lang), TODAY)) if b]
    paths.append(("follow", talk))
    # the farm check when no field is linked yet, and a field with no clear picture
    paths.append(("nofield", [{"who": "bot", "body": S["no_fields"].format(url=flows.site_url(lang) + "dashboard/")},
                              {"who": "bot", "body": "\n".join([S["sat_title"].format(date="13/12"), S["sat_unknown"].format(block="f3284")])}]))
    paths.append(("novoice", [{"who": "you", "tap": S["listen"]}, {"who": "bot", "body": S["voice_off"]}]))
    return [{"id": i, "msgs": [m for m in ms if m]} for i, ms in paths]


def build(lang: str) -> dict:
    groups = []
    for gid, paths in GROUPS:
        if gid == "own":
            groups.append({"id": gid, "paths": own(lang)})
            continue
        groups.append({"id": gid, "paths": [{"id": pid, "msgs": play(lang, s, t)} for pid, s, t in paths]})
    return {"lang": lang, "name": strings(lang)["lang_name"], "dir": "rtl" if lang in RTL else "ltr", "weekly": weekly_advice(lang), "groups": groups}


def _texts(data: dict) -> str:
    bits = []
    def walk(o):
        if isinstance(o, dict):
            [walk(v) for v in o.values()]
        elif isinstance(o, list):
            [walk(v) for v in o]
        elif isinstance(o, str):
            bits.append(o)
    walk(data)
    return "\n".join(bits)


def missing(lang: str, data: dict) -> list[str]:
    """Catalogue messages whose words appear nowhere in what the page will show."""
    shown, out = _texts(data), []
    def walk(o, p=""):
        for k, v in o.items():
            if isinstance(v, dict):
                walk(v, p + k + ".")
            elif k not in ("lang_name",) and p + k not in NOT_SENT:
                part = max(re.split(r"\{[^}]*\}", str(v)), key=len).strip().split("\n")[0].strip()
                if part and part not in shown:
                    out.append(p + k)
    walk(strings(lang))
    return out


def main() -> int:
    alerts.read_blocks = lambda *a, **k: FIELDS
    bad = 0
    for lang in LANGS:
        data = build(lang)
        gone = missing(lang, data)
        if gone:
            bad += 1
            print(f"{lang}: not shown: {gone}")
        (OUT / f"msgs-{lang}.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(f"bot messages: {len(LANGS)} languages written" + (f", {bad} with gaps" if bad else ", every message shown"))
    return int(bool(bad))


if __name__ == "__main__":
    sys.exit(main())
