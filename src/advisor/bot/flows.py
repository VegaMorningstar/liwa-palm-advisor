"""Conversation flows (BUILD_SPEC 5.3), independent of the messaging channel.

handle(con, phone, Inbound) -> list of outgoing messages:
  {"type": "text", "body": str}
  {"type": "buttons", "body": str, "buttons": [(id, title), ...]}      # WhatsApp: max 3, title <= 20
  {"type": "list", "body": str, "button": str, "rows": [(id, title)]}  # WhatsApp: max 10, title <= 24
  {"type": "sticker", "name": "welcome.webp", "body": "[sticker]"}     # animated decoration (media/)
  {"type": "audio", "path": "/…/x.ogg", "body": "[voice]"}             # voice note (voice.py)
A message may also carry "speak": the plain text the 🔊 Listen button reads aloud.
The same flows drive the WhatsApp webhook and the local simulator.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from functools import cache
from pathlib import Path

from advisor import db
from advisor.bot import parse, voice
from advisor.constants import C
from advisor.engine import advice as adv
from advisor.engine import field_tests
from advisor.engine.water_need import etc_week

LANGS = ["en", "hi", "ar", "ur"]
I18N = Path(__file__).resolve().parents[1] / "i18n"

# Command words: English always works; plus each language's own word.
COMMANDS = {
    "HELP": {"help", "?", "मदद", "مساعدة", "مدد"},
    "STOP": {"stop", "बंद", "توقف", "إيقاف", "بند", "روکیں"},
    "MY FARM": {"my farm", "farm", "मेरा खेत", "مزرعتي", "میرا فارم"},
    "LAST": {"last", "last advice", "पिछली सलाह", "آخر نصيحة", "پچھلا مشورہ"},
    "FLOW": {"flow", "bucket", "बाल्टी", "دلو", "بالٹی"},
    "EVEN": {"even", "drippers", "ड्रिपर", "نقاطات", "ڈرپر"},
    "SOIL": {"soil", "मिट्टी", "تربة", "مٹی"},
    "LISTEN": {"listen", "voice", "🔊", "सुनें", "आवाज़", "استمع", "صوت", "سنیں", "آواز"},
}

# Public project website shown in the welcome message (GitHub Pages; one folder per language).
SITE = "https://vegamorningstar.github.io/liwa-palm-advisor/"


def site_url(lang: str) -> str:
    return SITE if lang == "en" else f"{SITE}{lang}/"


@cache
def strings(lang: str) -> dict:
    return json.loads((I18N / f"{lang}.json").read_text("utf-8"))


@dataclass
class Inbound:
    kind: str = "text"        # text | button | photo | voice
    text: str = ""
    id: str = ""              # button / list reply id


def text(body: str) -> dict:
    return {"type": "text", "body": body}


def buttons(body: str, items: list[tuple[str, str]]) -> dict:
    return {"type": "buttons", "body": body, "buttons": items}


def sticker(name: str) -> dict:
    return {"type": "sticker", "name": name, "body": "[sticker]"}


def listenable(body: str, lang: str, make_spoken) -> dict:
    """Message with a 🔊 Listen button. make_spoken(S) rebuilds the text in a language a voice can read
    (Urdu users hear the Hindi text: voice.voice_lang)."""
    S = strings(lang)
    m = buttons(body, [("listen", S["listen"])])
    vl = voice.voice_lang(lang)
    m["speak"] = {"text": make_spoken(strings(vl)), "lang": vl}
    return m


def fmt(v: float) -> str:
    return f"{v:g}"


def command_of(t: str) -> str | None:
    w = " ".join(t.strip().lower().split())
    for cmd, words in COMMANDS.items():
        if w in words:
            return cmd
    return None


def handle(con, phone: str, msg: Inbound, today: date | None = None) -> list[dict]:
    today = today or date.today()
    u = db.user_for(con, phone)
    con.execute("UPDATE users SET last_in_at=? WHERE user_id=?", (db.now(), u["user_id"]))
    con.execute("INSERT INTO log(user_id, direction, kind, body, at) VALUES (?,?,?,?,?)",
                (u["user_id"], "in", msg.kind, msg.id or msg.text, db.now()))
    out = _route(con, u, msg, today)
    for m in out:
        con.execute("INSERT INTO log(user_id, direction, kind, body, at) VALUES (?,?,?,?,?)",
                    (u["user_id"], "out", m["type"], m["body"], db.now()))
        if m.get("speak"):   # what 🔊 Listen reads for this user next
            con.execute("INSERT INTO log(user_id, direction, kind, body, at) VALUES (?,?,?,?,?)",
                        (u["user_id"], "out", "speak", json.dumps(m["speak"], ensure_ascii=False), db.now()))
    con.commit()
    return out


def _route(con, u, msg: Inbound, today: date) -> list[dict]:
    state, data = u["state"], json.loads(u["state_json"] or "{}")
    lang = u["language"] or "en"
    S = strings(lang)
    cmd = command_of(msg.text) if msg.kind == "text" else None

    if cmd == "STOP":
        db.forget(con, u["user_id"])
        return [text(S["stopped"])]

    # 🔊 Listen works at any step and never changes the conversation state.
    if msg.id == "listen" or cmd == "LISTEN":
        row = con.execute("SELECT body FROM log WHERE user_id=? AND kind='speak' ORDER BY id DESC LIMIT 1",
                          (u["user_id"],)).fetchone()
        if row:
            sp = json.loads(row["body"])
            path = voice.speak(sp["text"], sp["lang"])
            if path:
                return [{"type": "audio", "path": str(path), "body": "[voice]"}]
        return [text(S["voice_off"])]

    # ---------- join ----------
    if state in ("new", "stopped") or not u["consent_at"] and not state.startswith("join_"):
        db.set_state(con, u["user_id"], "join_lang")
        return [{"type": "list", "body": S["pick_lang"], "button": "Language · भाषा",
                 "rows": [(f"lang_{l}", strings(l)["lang_name"]) for l in LANGS]}]
    if state == "join_lang":
        l = msg.id.removeprefix("lang_") if msg.id.startswith("lang_") else _lang_from_text(msg.text)
        if l not in LANGS:
            return [{"type": "list", "body": S["pick_lang"], "button": "Language · भाषा",
                     "rows": [(f"lang_{x}", strings(x)["lang_name"]) for x in LANGS]}]
        return _set_lang_and_intro(con, u, l)
    if state == "join_consent":
        if msg.id == "consent_yes" or _is_yes(msg.text, S):
            con.execute("UPDATE users SET consent_at=? WHERE user_id=?", (db.now(), u["user_id"]))
            db.set_state(con, u["user_id"], "join_code")
            return [text(S["ask_code"])]
        # A language picked late (tapping the old list, or typing "English") switches language.
        l = msg.id.removeprefix("lang_") if msg.id.startswith("lang_") else _lang_from_text(msg.text)
        if l in LANGS:
            return _set_lang_and_intro(con, u, l)
        # Only a clear "No" declines; anything unclear asks again instead of deleting the sign-up.
        if not (msg.id == "consent_no" or _is_no(msg.text, S)):
            return [buttons(S["consent"], [("consent_yes", S["agree"]), ("consent_no", S["disagree"])])]
        db.forget(con, u["user_id"])
        return [text(S["declined"])]
    if state == "join_code":
        code = msg.text.strip().upper()
        farm = con.execute("SELECT * FROM farms WHERE join_code=?", (code,)).fetchone()
        if not farm:
            return [text(S["bad_code"])]
        con.execute("UPDATE users SET farm_id=? WHERE user_id=?", (farm["farm_id"], u["user_id"]))
        if farm["irrigation_method"] and farm["usual_minutes"]:
            db.set_state(con, u["user_id"], "ready")
            return [text(S["joined"]), sticker("meter.webp")]
        db.set_state(con, u["user_id"], "join_method")
        return [_method_list(S)]
    if state == "join_method":
        m = msg.id.removeprefix("method_")
        if m not in S["methods"]:
            return [_method_list(S)]
        con.execute("UPDATE farms SET irrigation_method=? WHERE farm_id=?", (m, u["farm_id"]))
        db.set_state(con, u["user_id"], "join_minutes")
        return [text(S["ask_minutes"])]
    if state == "join_minutes":
        v = parse.first_number(msg.text)
        if not v or not 1 <= v <= 600:
            return [text(S["bad_minutes"])]
        con.execute("UPDATE farms SET usual_minutes=? WHERE farm_id=?", (v, u["farm_id"]))
        db.set_state(con, u["user_id"], "join_pools")
        return [buttons(S["ask_pools"], [("pools_yes", S["yes"]), ("pools_no", S["no"])])]
    if state == "join_pools":
        if msg.id not in ("pools_yes", "pools_no") and not (_is_yes(msg.text, S) or _is_no(msg.text, S)):
            return [buttons(S["ask_pools"], [("pools_yes", S["yes"]), ("pools_no", S["no"])])]
        pools = msg.id == "pools_yes" or _is_yes(msg.text, S)
        con.execute("UPDATE farms SET pools=? WHERE farm_id=?", (int(pools), u["farm_id"]))
        db.set_state(con, u["user_id"], "ready")
        return [text(S["joined"]), sticker("meter.webp")]

    # ---------- commands ----------
    if cmd == "HELP":
        db.set_state(con, u["user_id"], "ready")
        return [sticker("meter.webp"), text(S["help"])]
    if cmd == "MY FARM":
        return [text(_my_farm(con, u, S))]
    if cmd == "LAST":
        row = con.execute("SELECT * FROM advice WHERE farm_id=? ORDER BY id DESC LIMIT 1", (u["farm_id"],)).fetchone()
        if not row:
            return [text(S["no_advice_yet"])]
        a = adv.Advice(**json.loads(row["params_json"]))
        return [advice_message(a, u["language"] or "en", _farm(con, u))]
    if cmd == "FLOW":
        db.set_state(con, u["user_id"], "flow_seconds")
        return [text(S["flow_start"])]
    if cmd == "EVEN":
        db.set_state(con, u["user_id"], "even_seconds")
        return [text(S["even_start"])]
    if cmd == "SOIL":
        db.set_state(con, u["user_id"], "soil_top")
        return [text(S["soil_start"])]

    # ---------- field tests ----------
    if state == "flow_seconds":
        nums = [x for x in parse.all_numbers(msg.text) if x > 0]
        if not nums or len(nums) > 2:
            return [text(S["flow_start"])]
        # "litres seconds", or just seconds for a 10 litre bucket.
        litres, s = (nums[0], nums[1]) if len(nums) == 2 else (10.0, nums[0])
        flow = field_tests.flow_l_per_min(litres, s)
        f = _farm(con, u)
        if f["irrigation_method"] == "drip" and flow * 60 > C()["field_tests"]["drip_check_max_lph"]:
            return [text(S["flow_fast"].format(lph=fmt(round(flow * 60))))]
        con.execute("UPDATE farms SET flow_lpm=? WHERE farm_id=?", (flow, u["farm_id"]))
        _save_test(con, u["farm_id"], "flow", {"litres": litres, "seconds": s}, {"flow_lpm": flow})
        db.set_state(con, u["user_id"], "flow_emitters")
        return [text(S["flow_done"].format(flow=f"{flow:.2g}"))]
    if state == "flow_emitters":
        n = parse.first_number(msg.text)
        if not n or not 1 <= n <= 50:
            return [text(S["flow_done"].format(flow=f"{_farm(con, u)['flow_lpm']:.2g}"))]
        con.execute("UPDATE farms SET emitters_per_palm=? WHERE farm_id=?", (int(n), u["farm_id"]))
        db.set_state(con, u["user_id"], "ready")
        return [text(S["flow_saved"])]
    if state == "even_seconds":
        secs = [s for s in parse.all_numbers(msg.text) if s > 0]
        if len(secs) < 4:
            return [text(S["even_start"])]
        # Same cup each time, so flow is proportional to 1/seconds.
        res = field_tests.uniformity([1 / s for s in secs])
        _save_test(con, u["farm_id"], "uniformity", {"seconds": secs}, {"du": res.du, "rating": res.rating})
        db.set_state(con, u["user_id"], "ready")
        slow = ", ".join(str(i + 1) for i in res.low_idx)
        return [text(S[f"even_{res.rating}"].format(du=round(res.du * 100), slow=slow))]
    if state in ("soil_top", "soil_deep"):
        r = parse.reading(msg.text)
        if r.status != "ok":
            return [text(S["out_of_range"] if r.value is not None else S["not_a_number"])]
        depth = "0-30" if state == "soil_top" else "30-60"
        con.execute("INSERT INTO soil_tests(farm_id, user_id, depth, ec_1to1, confirmed, taken_at) VALUES (?,?,?,?,1,?)",
                    (u["farm_id"], u["user_id"], depth, r.value, db.now()))
        if state == "soil_top":
            db.set_state(con, u["user_id"], "soil_deep", {"top": r.value})
            return [text(S["soil_next"])]
        db.set_state(con, u["user_id"], "ready")
        return [text(S["soil_saved"].format(top=fmt(data.get("top", 0)), deep=fmt(r.value)))]

    # ---------- feedback ----------
    if msg.id in ("f_yes", "f_no", "f_prob"):
        last = con.execute("SELECT id FROM advice WHERE farm_id=? ORDER BY id DESC LIMIT 1", (u["farm_id"],)).fetchone()
        if last:
            con.execute("UPDATE advice SET followed=? WHERE id=?", (msg.id[2:], last["id"]))
        if msg.id == "f_prob":
            db.set_state(con, u["user_id"], "problem")
            return [text(S["problem_ask"])]
        return [text(S["thanks"])]
    if state == "problem" and msg.kind == "text":
        con.execute("INSERT INTO feedback(farm_id, text, created_at) VALUES (?,?,?)", (u["farm_id"], msg.text[:500], db.now()))
        db.set_state(con, u["user_id"], "ready")
        return [text(S["thanks"])]

    # ---------- reading ----------
    if state == "confirm":
        ec = data["ec"]
        if msg.id == "r_yes" or _is_yes(msg.text, S):
            con.execute("INSERT INTO readings(farm_id, user_id, ec_ms_cm, source, confirmed, taken_at) VALUES (?,?,?,?,1,?)",
                        (u["farm_id"], u["user_id"], ec, data.get("source", "text"), db.now()))
            db.set_state(con, u["user_id"], "ready")
            a = weekly_advice(con, u, today)
            return [sticker("water.webp"), advice_message(a, u["language"] or "en", _farm(con, u))]
        if msg.id == "r_no" or _is_no(msg.text, S):
            db.set_state(con, u["user_id"], "ready")
            return [text(S["ask_again"])]
        # A new number while confirming replaces the old one.
    if msg.kind == "photo":
        return [text(S["photo_soon"])]
    if msg.kind == "voice":
        return [text(S["voice_soon"])]
    r = parse.reading(msg.text)
    if r.status == "ok":
        db.set_state(con, u["user_id"], "confirm", {"ec": r.value})
        return [buttons(S["confirm"].format(ec=fmt(r.value)), [("r_yes", S["yes"]), ("r_no", S["no"])])]
    if r.status == "maybe_decimal":
        db.set_state(con, u["user_id"], "confirm", {"ec": r.suggestion})
        return [buttons(S["maybe_decimal"].format(raw=fmt(r.value), ec=fmt(r.suggestion)),
                        [("r_yes", S["yes"]), ("r_no", S["no"])])]
    if r.status == "out_of_range":
        return [text(S["out_of_range"])]
    return [text(S["not_a_number"]), sticker("meter.webp")]


# ---------- helpers ----------
def _set_lang_and_intro(con, u, l: str) -> list[dict]:
    con.execute("UPDATE users SET language=? WHERE user_id=?", (l, u["user_id"]))
    db.set_state(con, u["user_id"], "join_consent")
    S = strings(l)
    intro = listenable(S["intro"].format(url=site_url(l)), l, lambda T: T["intro"].format(url=""))
    return [sticker("welcome.webp"), intro,
            buttons(S["consent"], [("consent_yes", S["agree"]), ("consent_no", S["disagree"])])]


def _lang_from_text(t: str) -> str | None:
    # Names only, never bare codes: "Hi" is a greeting, not a request for Hindi (code "hi").
    t = t.strip().lower()
    for l in LANGS:
        if t == strings(l)["lang_name"].lower():
            return l
    return {"english": "en", "hindi": "hi", "arabic": "ar", "urdu": "ur", "1": "en", "2": "hi", "3": "ar", "4": "ur"}.get(t)


def _is_yes(t: str, S: dict) -> bool:
    return t.strip().lower() in {"yes", "y", "ok", S["yes"].lower(), S["agree"].lower()}


def _is_no(t: str, S: dict) -> bool:
    return t.strip().lower() in {"no", "n", S["no"].lower()}


def _method_list(S: dict) -> dict:
    return {"type": "list", "body": S["ask_method"], "button": S["methods_btn"],
            "rows": [(f"method_{k}", v) for k, v in S["methods"].items()]}


def _farm(con, u):
    return con.execute("SELECT * FROM farms WHERE farm_id=?", (u["farm_id"],)).fetchone()


def _save_test(con, farm_id, kind, values, result):
    con.execute("INSERT INTO field_tests(farm_id, kind, values_json, result_json, taken_at) VALUES (?,?,?,?,?)",
                (farm_id, kind, json.dumps(values), json.dumps(result), db.now()))


def _my_farm(con, u, S) -> str:
    f = _farm(con, u)
    r = con.execute("SELECT * FROM readings WHERE farm_id=? AND confirmed=1 ORDER BY id DESC LIMIT 1", (u["farm_id"],)).fetchone()
    return S["my_farm"].format(farm=f["farm_id"], method=S["methods"].get(f["irrigation_method"] or "", "?"),
                               minutes=fmt(f["usual_minutes"] or 0),
                               ec=fmt(r["ec_ms_cm"]) if r else S["no_reading_yet"],
                               date=r["taken_at"][:10] if r else "–")


def farm_week(con, farm_id: str, today: date) -> adv.FarmWeek:
    f = con.execute("SELECT * FROM farms WHERE farm_id=?", (farm_id,)).fetchone()
    r = con.execute("SELECT * FROM readings WHERE farm_id=? AND confirmed=1 ORDER BY id DESC LIMIT 1", (farm_id,)).fetchone()
    w = {row["date"]: row for row in con.execute(
        "SELECT * FROM weather WHERE farm_id=? AND date BETWEEN ? AND ?",
        (farm_id, (today - timedelta(days=7)).isoformat(), (today + timedelta(days=6)).isoformat()))}
    nxt = [(today + timedelta(days=i)).isoformat() for i in range(7)]
    prv = [(today - timedelta(days=i)).isoformat() for i in range(7, 0, -1)]
    et = lambda days: [w[d]["et0_mm"] if d in w else None for d in days]
    tmax = [w[d]["tmax_c"] for d in nxt if d in w and w[d]["tmax_c"] is not None]
    stressed = [row["block_id"] for row in con.execute(
        "SELECT s.block_id FROM stress s JOIN blocks b USING(block_id) WHERE b.farm_id=? AND s.flagged=1", (farm_id,))]
    return adv.FarmWeek(
        today=today, method=f["irrigation_method"] or "drip",
        last_reading_ec=r["ec_ms_cm"] if r else None,
        last_reading_date=datetime.fromisoformat(r["taken_at"]).date() if r else None,
        pools=bool(f["pools"]), etc_this=etc_week(et(nxt)), etc_last=etc_week(et(prv)),
        tmax_week=max(tmax) if tmax else None, stressed_blocks=stressed,
        usual_minutes=f["usual_minutes"], flow_lpm=f["flow_lpm"], emitters_per_palm=f["emitters_per_palm"])


def weekly_advice(con, u, today: date) -> adv.Advice:
    fw = farm_week(con, u["farm_id"], today)
    a = adv.pick(fw)
    con.execute("INSERT INTO advice(farm_id, user_id, week, action_code, params_json, sent_at) VALUES (?,?,?,?,?,?)",
                (u["farm_id"], u["user_id"], f"{today.isocalendar()[0]}-W{today.isocalendar()[1]:02d}", a.code,
                 json.dumps(a.__dict__), datetime.now(UTC).isoformat(timespec="seconds")))
    return a


def advice_message(a: adv.Advice, lang: str, farm) -> dict:
    """The week's action, the test-version note, and a 🔊 Listen button."""
    S = strings(lang)
    return listenable(render_advice(a, S, farm) + "\n\n" + S["test_note"], lang,
                      lambda T: render_advice(a, T, farm) + "\n" + T["test_note"])


def render_advice(a: adv.Advice, S: dict, farm) -> str:
    ec = a.ec
    lines = [S["advice"][a.code].format(ec=fmt(ec) if ec is not None else "?", pct=abs(a.pct),
                                        block=(a.block or "").split("_")[-1])]
    if a.minutes and a.pct:
        lines.append(S["dose"].format(minutes=a.minutes, usual=fmt(farm["usual_minutes"])))
        if a.litres_per_palm:
            lines.append(S["dose_litres"].format(litres=int(a.litres_per_palm)))
    if a.hot_day:
        lines.append(S["hot_day"])
    return "\n".join(lines)
