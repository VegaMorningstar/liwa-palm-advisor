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
import re
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from functools import cache
from pathlib import Path

from advisor import boundary, db
from advisor.bot import parse, voice
from advisor.constants import C
from advisor.engine import advice as adv
from advisor.engine import field_tests
from advisor.engine.water_need import etc_week

LANGS = ["en", "ar", "hi", "ur", "bn", "ps", "ml", "ne", "ta", "te", "fil"]   # order of the language list
LIST_LANGS = 9                            # WhatsApp lists hold 10 rows: 9 languages and a row that opens the rest
SITE_LANGS = {"en", "hi", "ar", "ur"}     # languages the website is published in; others get the English page
I18N = Path(__file__).resolve().parents[1] / "i18n"

# Command words: English always works; plus each language's own word.
COMMANDS = {
    "HELP": {"help", "?", "commands", "menu", "options", "मदद", "مساعدة", "مدد", "সাহায্য", "സഹായം", "مرسته", "tulong",
             "मद्दत", "உதவி", "సహాయం"},
    "STOP": {"stop", "बंद", "توقف", "إيقاف", "بند", "روکیں", "বন্ধ", "থামুন", "നിർത്തുക", "ودروئ", "بند کړئ", "itigil", "tigil",
             "बन्द", "நிறுத்து", "நிறுத்துங்கள்", "ఆపు", "ఆపండి"},
    "MY FARM": {"my farm", "farm", "मेरा खेत", "مزرعتي", "میرا فارم", "আমার খামার", "എന്റെ ഫാം", "زما فارم", "farm ko",
                "मेरो फार्म", "என் பண்ணை", "నా పొలం"},
    "LAST": {"last", "last advice", "पिछली सलाह", "آخر نصيحة", "پچھلا مشورہ", "শেষ পরামর্শ", "അവസാന ഉപദേശം", "وروستۍ سلا", "وروستۍ مشوره", "huling payo",
             "अन्तिम सल्लाह", "கடைசி ஆலோசனை", "చివరి సలహా", "അവസാന നിർദേശം"},
    "FLOW": {"flow", "bucket", "बाल्टी", "دلو", "بالٹی", "বালতি", "ബക്കറ്റ്", "سطل", "balde", "बाल्टिन", "வாளி", "బకెట్"},
    "EVEN": {"even", "drippers", "ड्रिपर", "نقاطات", "ڈرپر", "ড্রিপার", "ഡ്രിപ്പർ", "ډرپر", "டிரிப்பர்", "డ్రిప్పర్"},
    "SOIL": {"soil", "मिट्टी", "تربة", "مٹی", "মাটি", "മണ്ണ്", "خاوره", "lupa", "माटो", "மண்", "మట్టి"},
    "LISTEN": {"listen", "voice", "🔊", "सुनें", "आवाज़", "استمع", "صوت", "سنیں", "آواز", "শুনুন", "കേൾക്കുക", "واورئ", "pakinggan",
               "सुन्नुहोस्", "கேளுங்கள்", "వినండి"},
    "LANGUAGE": {"language", "languages", "lang", "change language", "لغات", "भाषाएं", "भाषाएँ", "زبانیں", "भाषा", "लैंग्वेज", "لغة", "اللغة", "زبان", "ভাষা", "ഭാഷ", "ژبه", "wika", "மொழி", "భాష"},
    "ALERTS": {"alerts", "alert", "satellite", "अलर्ट", "सैटेलाइट", "تنبيهات", "تنبيه", "التنبيهات", "الرٹ", "سیٹلائٹ", "সতর্কতা", "স্যাটেলাইট", "خبرتیا", "خبرتیاوې",
               "അലർട്ട്", "स्याटेलाइट", "எச்சரிக்கை", "అలర్ట్", "alerto"},
    "PEST": {"pest", "pests", "weevil", "sick palm", "red palm weevil", "bug", "insect", "घुन", "कीड़ा", "कीट", "सूंडी", "سوسة", "سوسة النخيل", "حشرة", "آفة", "سونڈی", "کیڑا",
             "পোকা", "চিনজী", "چینجی", "ചെല്ലി", "കീടം", "घुन", "वण्डु", "வண்டு", "பூச்சி", "పురుగు", "peste", "uod"},
    "WHY": {"why", "explain", "क्यों", "لماذا", "کیوں", "কেন", "ولې", "എന്തുകൊണ്ട്", "किन", "ஏன்", "ఎందుకు", "bakit"},
    "READ": {"reading", "read", "send a reading"},
    "UNITS": {"units", "unit", "change units", "change unit", "meter unit", "यूनिट", "इकाई", "मीटर यूनिट",
              "وحدة", "الوحدة", "الوحدات", "وحدة القياس", "یونٹ", "اکائی", "میٹر یونٹ", "ইউনিট", "യൂണിറ്റ്", "واحد", "युनिट", "யூனிட்", "యూనిట్"},
    "CANCEL": {"cancel", "back", "exit", "रद्द", "वापस", "कैंसल", "إلغاء", "الغاء", "رجوع", "منسوخ", "واپس", "کینسل", "বাতিল", "റദ്ദാക്കുക", "لغوه", "kanselahin", "ரத்து", "రద్దు"},
}
# Buttons under the greeting that do what the command word does.
CMD_IDS = {"cmd_read": "READ", "cmd_last": "LAST", "cmd_pest": "PEST", "cmd_flow": "FLOW", "cmd_even": "EVEN", "cmd_soil": "SOIL", "cmd_farm": "MY FARM",
           "cmd_alerts": "ALERTS", "cmd_language": "LANGUAGE", "cmd_units": "UNITS", "cmd_help": "HELP", "cmd_why": "WHY"}
# Sign-up steps after consent: the farmer can still switch language here, and the step is asked again.
JOIN_STEPS = ("join_code", "join_method", "join_minutes", "join_pools", "join_unit", "join_role", "join_animals")

# Everyday replies farmers type instead of tapping a button. Shared across languages: no collisions.
YES = {"yes", "y", "yeah", "yep", "ya", "ok", "okay", "sure", "correct", "right", "👍", "✅", "✔️", "👌",
       "نعم", "ايوه", "أيوه", "ايوا", "اي", "إي", "اكيد", "أكيد", "صح", "تمام", "صحيح", "موافق",
       "हाँ", "हां", "हा", "जी", "जी हाँ", "जी हां", "ठीक", "ठीक है", "सही", "haan", "han", "ha", "ji", "theek", "sahi",
       "ہاں", "جی", "جی ہاں", "ٹھیک", "ٹھیک ہے", "درست",
       "হ্যাঁ", "হাঁ", "জি", "জ্বি", "ঠিক", "ঠিক আছে",
       "അതെ", "ശരി", "ശരിയാണ്", "athe", "sheri", "هو", "سمه ده", "سم دی", "oo", "opo", "tama", "sige",
       "हो", "हजुर", "हुन्छ", "ठीक छ", "hunchha", "ஆம்", "ஆமா", "சரி", "aam", "seri", "అవును", "సరే", "avunu", "sare"}
NO = {"no", "n", "nope", "nah", "wrong", "❌", "👎", "لا", "لأ", "كلا", "غلط", "خطأ",
      "नहीं", "नही", "ना", "गलत", "ग़लत", "nahi", "nahin", "galat", "نہیں", "نہ", "না", "ভুল", "അല്ല", "ഇല്ല", "വേണ്ട", "തെറ്റ്", "alla", "illa", "نه", "غلطه", "mali",
      "होइन", "छैन", "hoina", "இல்லை", "வேண்டாம்", "தவறு", "illai", "కాదు", "లేదు", "వద్దు", "తప్పు", "kadu", "ledu"}   # not "hindi" (Tagalog "no"): it is also a language name, see _lang_from_text
GREET = {"hi", "hello", "hey", "hii", "hiii", "helo", "hallo", "salam", "salaam", "assalamualaikum", "good morning",
         "السلام عليكم", "سلام", "مرحبا", "مرحباً", "اهلا", "أهلا", "هلا", "صباح الخير", "مساء الخير",
         "नमस्ते", "नमस्कार", "राम राम", "हेलो", "हाय", "السلام علیکم", "ہیلو", "👋",
         "হাই", "হ্যালো", "সালাম", "আসসালামু আলাইকুম", "নমস্কার", "ഹായ്", "ഹലോ", "നമസ്കാരം", "سلامونه", "kumusta", "kamusta", "magandang umaga", "magandang hapon",
         "namaste", "வணக்கம்", "vanakkam", "నమస్తే", "నమస్కారం", "హాయ్"}
THANKS = {"thanks", "thank you", "thx", "thank u", "ty", "shukran", "shukriya", "dhanyavad", "🙏", "❤️",
          "شكرا", "شكراً", "مشكور", "يعطيك العافية", "धन्यवाद", "शुक्रिया", "थैंक्यू", "شکریہ", "تھینک یو",
          "ধন্যবাদ", "dhonnobad", "നന്ദി", "nanni", "مننه", "manana", "salamat", "salamat po", "நன்றி", "nandri", "ధన్యవాదాలు", "థాంక్స్"}
_PUNCT = re.compile(r"[.,!?؟।،؛:;\-_*~\"'()]+")

# Public project website shown in the welcome message (GitHub Pages; one folder per language).
SITE = "https://vegamorningstar.github.io/liwa-palm-advisor/"


def site_url(lang: str) -> str:
    return f"{SITE}{lang}/" if lang in SITE_LANGS - {"en"} else SITE


@cache
def strings(lang: str) -> dict:
    return json.loads((I18N / f"{lang}.json").read_text("utf-8"))


@dataclass
class Inbound:
    kind: str = "text"        # text | button | photo | voice
    text: str = ""
    id: str = ""              # button / list reply id
    mid: str = ""             # WhatsApp's id of the message


def text(body: str) -> dict:
    return {"type": "text", "body": body}


def buttons(body: str, items: list[tuple[str, str]]) -> dict:
    return {"type": "buttons", "body": body, "buttons": items}


def sticker(name: str) -> dict:
    return {"type": "sticker", "name": name, "body": "[sticker]"}


def thanks_sticker(lang: str) -> dict:
    """The mascot hugging a heart, with "thank you" written in the farmer's own language."""
    return sticker(f"thanks_{lang if lang in LANGS else 'en'}.webp")


# The mascot's mood matches the week's advice (scripts/make_stickers.py draws them).
ADVICE_STICKER = {"STEADY": "happy.webp", "HEAT_UP": "heat.webp", "HEAT_DOWN": "heat.webp",
                  "LEACH": "wash.webp", "STRESS_SALT": "wash.webp",
                  "REFER": "expert.webp", "DRAIN": "careful.webp", "STRESS_CHECK": "weak.webp",
                  "ASK_READING": "meter.webp"}
# Weather warnings: the sun for heat, the umbrella for rain, the magnifying glass for pests, the locust for locusts.
WEATHER_STICKER = {"heat": "heat.webp", "animals": "animals.webp", "rain": "rain.webp", "pest": "pest.webp", "locust": "locust.webp"}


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


def norm(t: str) -> str:
    """Lower case, punctuation off, single spaces: "Help!" and "help" are the same word."""
    return " ".join(_PUNCT.sub(" ", t.strip().lower()).split())


def command_of(t: str) -> str | None:
    w = norm(t)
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
        if m.get("speak"):   # what this message's own 🔊 Listen button reads, also when it is tapped much later
            n = con.execute("INSERT INTO log(user_id, direction, kind, body, at) VALUES (?,?,?,?,?)",
                            (u["user_id"], "out", "speak", json.dumps(m["speak"], ensure_ascii=False), db.now())).lastrowid
            m["buttons"] = [(f"listen:{n}" if i == "listen" else i, t) for i, t in m["buttons"]]
    con.commit()
    return out


def _route(con, u, msg: Inbound, today: date) -> list[dict]:
    state, data = u["state"], json.loads(u["state_json"] or "{}")
    lang = u["language"] or "en"
    S = strings(lang)
    cmd = command_of(msg.text) if msg.kind == "text" else CMD_IDS.get(msg.id)

    if cmd == "STOP":
        db.forget(con, u["user_id"])
        return [sticker("bye.webp"), text(S["stopped"])]

    # 🔊 Listen works at any step and never changes the conversation state.
    if msg.id.split(":")[0] == "listen" or cmd == "LISTEN":
        sp = _spoken(con, u, msg)
        if sp:
            path = voice.speak(sp["text"], sp["lang"])
            if path:
                return [{"type": "audio", "path": str(path), "body": "[voice]"}]
        return [text(S["voice_off"])]

    if msg.id == "lang_more":       # second page of the language list
        return [buttons(S["pick_lang"].split("\n\n")[-1], [(f"lang_{l}", strings(l)["lang_name"]) for l in LANGS[LIST_LANGS:]])]

    # "FIELD e0123": sent by the WhatsApp button of a field on the website map.
    field_ids, line = _fields_in(msg.text), boundary.CODE.search(msg.text or "")
    if field_ids or line:          # the map may send both: the fields, and the line the farmer drew
        note = " ".join(field_ids) + (f" boundary {line.group(1)}" if line else "")
        if u["consent_at"] and u["farm_id"] and state not in JOIN_STEPS:
            return [*_from_map(con, u, S, note), farm_check(con, u, S, u["alerts"])]
        con.execute("UPDATE users SET pending_field=? WHERE user_id=?", (note, u["user_id"]))
        if state in JOIN_STEPS:
            return [_join_prompt(state, S, con)]

    # ---------- join ----------
    if state in ("new", "stopped") or not u["consent_at"] and not state.startswith("join_"):
        db.set_state(con, u["user_id"], "join_lang")
        return [_lang_list(S)]
    if state == "join_lang":
        l = msg.id.removeprefix("lang_") if msg.id.startswith("lang_") else _lang_from_text(msg.text)
        if l not in LANGS:
            return [_lang_list(S)]
        return _set_lang_and_intro(con, u, l)
    if state == "join_consent":
        if msg.id == "consent_yes" or _is_yes(msg.text, S):
            con.execute("UPDATE users SET consent_at=? WHERE user_id=?", (db.now(), u["user_id"]))
            db.set_state(con, u["user_id"], "join_code")
            return [_ask_code(con, S)]
        # A language picked late (tapping the old list, or typing "English") switches language.
        l = msg.id.removeprefix("lang_") if msg.id.startswith("lang_") else _lang_from_text(msg.text, S)
        if l in LANGS:
            return _set_lang_and_intro(con, u, l)
        # Only a clear "No" declines; anything unclear asks again instead of deleting the sign-up.
        if not (msg.id == "consent_no" or _is_no(msg.text, S)):
            return [_consent(S, lang)]
        db.forget(con, u["user_id"])
        return [text(S["declined"])]
    if state in JOIN_STEPS:
        if cmd == "LANGUAGE":
            return [_lang_list(S, intro=False)]
        l = msg.id.removeprefix("lang_") if msg.id.startswith("lang_") else (
            None if parse.all_numbers(msg.text) else _lang_from_text(msg.text, S))   # "2" here is a unit or minutes
        if l in LANGS:
            con.execute("UPDATE users SET language=? WHERE user_id=?", (l, u["user_id"]))
            T = strings(l)
            return [text(T["lang_changed"]), _join_prompt(state, T, con)]
        # "Hi", "help" or "thanks" in the middle of signing up is not a wrong answer: ask the question again.
        w = norm(msg.text)
        if msg.kind in ("voice", "other", "photo") or cmd in ("HELP", "CANCEL", "READ") or msg.kind == "text" and (w in GREET or w in THANKS):
            return [_join_prompt(state, S, con)]
    if state == "join_code":
        farm = _farm_by_code(con, DEMO_CODE if msg.id == "try_demo" else msg.text)
        if not farm:
            return [_ask_code(con, S, S["bad_code"])]
        if farm["join_code"] == DEMO_CODE:
            farm = _own_demo(con, u, farm)
            if msg.id == "try_demo":            # just looking: no meter in hand, so do not ask about one
                con.execute("UPDATE farms SET meter_unit='ds_m' WHERE farm_id=?", (farm["farm_id"],))
                con.execute("UPDATE users SET farm_id=? WHERE user_id=?", (farm["farm_id"], u["user_id"]))
                db.set_state(con, u["user_id"], "join_role")
                return [role_buttons(S)]
        con.execute("UPDATE users SET farm_id=? WHERE user_id=?", (farm["farm_id"], u["user_id"]))
        if farm["irrigation_method"] and farm["usual_minutes"]:
            db.set_state(con, u["user_id"], "join_unit")
            return [unit_buttons(S, S["ask_unit"])]
        db.set_state(con, u["user_id"], "join_method")
        return [_method_list(S)]
    if state == "join_method":
        m = msg.id.removeprefix("method_") if msg.id else _method_from_text(msg.text)
        if m not in S["methods"]:
            return [_method_list(S)]
        con.execute("UPDATE farms SET irrigation_method=? WHERE farm_id=?", (m, u["farm_id"]))
        db.set_state(con, u["user_id"], "join_minutes")
        return [text(S["ask_minutes"])]
    if state == "join_minutes":
        v = parse.minutes(msg.text)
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
        db.set_state(con, u["user_id"], "join_unit")
        return [unit_buttons(S, S["ask_unit"])]
    if state == "join_unit":
        unit = _unit_of(msg)
        if not unit:
            return [unit_buttons(S, S["ask_unit"])]
        con.execute("UPDATE farms SET meter_unit=? WHERE farm_id=?", (unit, u["farm_id"]))
        db.set_state(con, u["user_id"], "join_role")
        return [role_buttons(S)]
    if state == "join_role":
        role = _role_of(msg, S)
        if not role:
            return [role_buttons(S)]
        con.execute("UPDATE users SET role=?, alerts=? WHERE user_id=?", (role, int(role == "owner"), u["user_id"]))
        if role == "owner" and _farm(con, u)["livestock"] is None:
            db.set_state(con, u["user_id"], "join_animals")
            return [animal_buttons(S)]
        return _joined(con, u, S, role == "owner")
    if state == "join_animals":
        if not (msg.id in ("animals_yes", "animals_no") or _is_yes(msg.text, S) or _is_no(msg.text, S)):
            return [animal_buttons(S)]
        _save_animals(con, u, msg.id == "animals_yes" or _is_yes(msg.text, S))
        return _joined(con, u, S, True)

    # ---------- any time after joining ----------
    if cmd == "LANGUAGE":
        return [sticker("language.webp"), _lang_list(S, intro=False)]
    if msg.id.startswith("lang_") and msg.id[5:] in LANGS:
        con.execute("UPDATE users SET language=? WHERE user_id=?", (msg.id[5:], u["user_id"]))
        return [text(strings(msg.id[5:])["lang_changed"])]
    if cmd == "ALERTS":
        return [sticker("satellite.webp"), farm_check(con, u, S, u["alerts"])]
    if msg.id in ("alerts_on", "alerts_off"):
        on = int(msg.id == "alerts_on")
        con.execute("UPDATE users SET alerts=? WHERE user_id=?", (on, u["user_id"]))
        ask = on and u["farm_id"] and _farm(con, u)["livestock"] is None
        return [text(S[msg.id])] + ([animal_buttons(S)] if ask else [])
    if msg.id in ("animals_yes", "animals_no"):
        _save_animals(con, u, msg.id == "animals_yes")
        return [thanks_sticker(lang), text(S["thanks"])]
    if cmd == "CANCEL":
        db.set_state(con, u["user_id"], "ready")
        return [text(S["cancelled"])]
    if cmd == "UNITS":
        db.set_state(con, u["user_id"], "set_unit")
        return [unit_buttons(S, S["ask_unit"])]
    if msg.kind == "voice" and state == "problem":
        con.execute("INSERT INTO feedback(farm_id, text, created_at) VALUES (?,?,?)", (u["farm_id"], "[voice note]", db.now()))
        db.set_state(con, u["user_id"], "ready")
        return [thanks_sticker(lang), text(S["thanks"])]
    if msg.kind == "other":
        return [text(S["other_kind"])]
    if msg.kind == "text" and state in ("ready", "confirm") and not parse.all_numbers(msg.text):
        w = norm(msg.text)
        if w in GREET or w.split(" ")[0] in GREET:
            f = _farm(con, u) if u["farm_id"] else None
            unit = f["meter_unit"] if f else None
            return [sticker("hello.webp"), greet_buttons(S, unit)]
        if w in THANKS or (state == "ready" and w in YES):
            return [thanks_sticker(lang), text(S["welcome"])]

    # ---------- commands ----------
    if cmd == "HELP":
        db.set_state(con, u["user_id"], "ready")
        return [menu(S)]
    if cmd == "READ":
        db.set_state(con, u["user_id"], "ready")
        return [sticker("meter.webp"), text(S["advice"]["ASK_READING"])]
    if cmd == "PEST" or msg.id == "ph_palm":
        if msg.id == "ph_palm" and data.get("photo"):          # the photo came first, then "a sick palm"
            return _save_pest(con, u, S, data["photo"], "")
        db.set_state(con, u["user_id"], "pest")
        return [sticker("pest.webp"), text(S["pest_start"])]
    if msg.id == "ph_meter":
        db.set_state(con, u["user_id"], "ready")
        return [text(S["photo_soon"])]
    if cmd == "MY FARM":
        return [buttons(_my_farm(con, u, S), [("cmd_last", S["menu"]["last"]), ("cmd_alerts", S["menu"]["alerts"]), menu_button(S)])]
    if cmd in ("LAST", "WHY"):
        row = con.execute("SELECT * FROM advice WHERE farm_id=? ORDER BY id DESC LIMIT 1", (u["farm_id"],)).fetchone()
        if not row:
            return [text(S["no_advice_yet"])]
        a = adv.Advice(**json.loads(row["params_json"]))
        return [why_message(a, lang)] if cmd == "WHY" else [advice_message(a, lang, _farm(con, u))]
    if msg.id == "demo_read" and u["farm_id"]:       # the guided try-out: the example reading, as if the person had typed it
        unit = _farm(con, u)["meter_unit"] or "ds_m"
        return _reading_reply(con, u, S, DEMO_READING[unit], unit)
    if msg.id == "demo_alert":
        show = [("w_animals", {"day": "18/7", "v": 46})] if _farm(con, u)["livestock"] else []
        out = [listenable(S[k].format(**p), lang, lambda T, k=k, p=p: T[k].format(**p)) for k, p in [("alert", {"block": "demo2"}), *show]]
        out[0]["buttons"].append(("cmd_read", S["menu"]["read"]))
        out[-1]["buttons"].append(menu_button(S))
        return [text(S["demo_alert"]), sticker("careful.webp"), *out]
    if cmd == "FLOW":
        db.set_state(con, u["user_id"], "flow_seconds")
        return [sticker("flow.webp"), text(S["flow_start"])]
    if cmd == "EVEN":
        db.set_state(con, u["user_id"], "even_seconds")
        return [sticker("drip.webp"), text(S["even_start"])]
    if cmd == "SOIL":
        db.set_state(con, u["user_id"], "soil_top")
        return [sticker("soil.webp"), text(S["soil_start"])]

    # ---------- meter unit (UNITS, or the question after an odd number) ----------
    if state in ("set_unit", "unit_check") or msg.id.startswith("unit_"):
        unit = _unit_of(msg, digits=state != "unit_check")   # while a number waits, a typed "2" is a new reading
        if unit:
            con.execute("UPDATE farms SET meter_unit=? WHERE farm_id=?", (unit, u["farm_id"]))
            if state == "unit_check":        # the number that raised the question, read again in the new unit
                return _reading_reply(con, u, S, data["text"], unit, checked=True)
            db.set_state(con, u["user_id"], "ready")
            return [text(S["unit_saved"].format(unit=S["units"][unit]))]
        if not parse.all_numbers(msg.text) and msg.kind == "text":
            body = S["ask_unit_first"] if state == "unit_check" else S["ask_unit"]
            return [unit_buttons(S, body + "\n\n" + S["cancel_hint"])]

    # ---------- field tests ----------
    if state == "flow_seconds":
        nums = [x for x in parse.all_numbers(msg.text) if x > 0]
        if not nums or len(nums) > 2:
            return [text(S["flow_start"] + "\n\n" + S["cancel_hint"])]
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
            return [text(S["flow_done"].format(flow=f"{_farm(con, u)['flow_lpm']:.2g}") + "\n\n" + S["cancel_hint"])]
        con.execute("UPDATE farms SET emitters_per_palm=? WHERE farm_id=?", (int(n), u["farm_id"]))
        db.set_state(con, u["user_id"], "ready")
        return [text(S["flow_saved"])]
    if state == "even_seconds":
        secs = [s for s in parse.all_numbers(msg.text) if s > 0]
        if len(secs) < 4:
            return [text(S["even_start"] + "\n\n" + S["cancel_hint"])]
        # Same cup each time, so flow is proportional to 1/seconds.
        res = field_tests.uniformity([1 / s for s in secs])
        _save_test(con, u["farm_id"], "uniformity", {"seconds": secs}, {"du": res.du, "rating": res.rating})
        db.set_state(con, u["user_id"], "ready")
        slow = ", ".join(str(i + 1) for i in res.low_idx)
        return [text(S[f"even_{res.rating}"].format(du=round(res.du * 100), slow=slow))]
    if state in ("soil_top", "soil_deep"):
        r = parse.reading(msg.text)
        if r.status != "ok":
            return [text((S["out_of_range"] if r.value is not None else S["not_a_number"]) + "\n\n" + S["cancel_hint"])]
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
        # the question is about last week's advice, not the one that has just been sent
        last = con.execute("SELECT id FROM advice WHERE farm_id=? ORDER BY (id=?) DESC, id DESC LIMIT 1", (u["farm_id"], data.get("follow", 0))).fetchone()
        if last:
            con.execute("UPDATE advice SET followed=? WHERE id=?", (msg.id[2:], last["id"]))
        if msg.id == "f_prob":
            db.set_state(con, u["user_id"], "problem")
            return [text(S["problem_ask"])]
        return [thanks_sticker(lang), text(S["thanks"])]
    if state == "problem" and msg.kind == "text":
        con.execute("INSERT INTO feedback(farm_id, text, created_at) VALUES (?,?,?)", (u["farm_id"], msg.text[:500], db.now()))
        db.set_state(con, u["user_id"], "ready")
        return [thanks_sticker(lang), text(S["thanks"])]

    # ---------- sick palm ----------
    if state == "pest" and (msg.kind in ("photo", "voice") or (msg.kind == "text" and msg.text.strip())):
        return _save_pest(con, u, S, msg.id if msg.kind != "text" else "", msg.text)

    # ---------- reading ----------
    if state == "confirm":
        ec = data["ec"]
        if msg.id == "r_yes" or _is_yes(msg.text, S):
            con.execute("INSERT INTO readings(farm_id, user_id, ec_ms_cm, source, confirmed, taken_at, raw_value, raw_unit) "
                        "VALUES (?,?,?,?,1,?,?,?)", (u["farm_id"], u["user_id"], ec, data.get("source", "text"), db.now(),
                                                     data.get("raw"), data.get("unit")))
            db.set_state(con, u["user_id"], "ready")
            before = con.execute("SELECT * FROM advice WHERE farm_id=? ORDER BY id DESC LIMIT 1", (u["farm_id"],)).fetchone()
            a = weekly_advice(con, u, today)
            return [sticker(ADVICE_STICKER.get(a.code, "water.webp")), advice_message(a, lang, _farm(con, u)), *_after_advice(con, u, S, before)]
        if msg.id == "r_no" or _is_no(msg.text, S):
            db.set_state(con, u["user_id"], "ready")
            return [text(S["ask_again"])]
        # A new number while confirming replaces the old one.
    if msg.kind == "photo" and parse.first_number(msg.text) is None:
        db.set_state(con, u["user_id"], "photo", {"photo": msg.id})
        return [sticker("photo.webp"), buttons(S["ask_photo"], [("ph_meter", S["ph_meter"]), ("ph_palm", S["ph_palm"])])]
    if msg.kind == "voice":
        return [sticker("voice.webp"), text(S["voice_soon"])]
    if parse.water(msg.text, "ds_m").status != "none":
        unit = _farm(con, u)["meter_unit"]
        if not unit:                         # joined before the unit question existed: ask once, keep the number
            db.set_state(con, u["user_id"], "unit_check", {"text": msg.text})
            return [unit_buttons(S, S["ask_unit_first"])]
        return _reading_reply(con, u, S, msg.text, unit)
    if msg.kind == "button":   # a tap on a button from an older message
        return [sticker("unsure.webp"), buttons(S["old_button"], [menu_button(S)])]
    return [sticker("meter.webp"), buttons(S["not_a_number"], [menu_button(S)])]


# ---------- helpers ----------
def _spoken(con, u, msg: Inbound) -> dict | None:
    """The text behind the 🔊 Listen button that was tapped (or of the latest message, for the typed word)."""
    n = msg.id.partition(":")[2]
    row = con.execute("SELECT body FROM log WHERE user_id=? AND kind='speak' ORDER BY (id=?) DESC, id DESC LIMIT 1",
                      (u["user_id"], int(n) if n.isdigit() else 0)).fetchone()
    return json.loads(row["body"]) if row else None


def wants_voice(con, phone: str, msg: Inbound) -> dict | None:
    """Lets the service make a voice note before it takes its turn in the queue, so nobody waits for somebody else's."""
    if msg.id.split(":")[0] != "listen" and not (msg.kind == "text" and command_of(msg.text) == "LISTEN"):
        return None
    return _spoken(con, db.user_for(con, phone), msg)


DEMO_CODE = "DEMO1"
DEMO_READING = {"ds_m": "5.2", "us_cm": "5200", "ppm": "2600"}       # the same water on three kinds of meter
DEMO_PAST = (4.6, 4.8, 5.0, 5.1)                                     # four example weeks, so the trend has something to show
fresh_weather = None            # set by the service (app.py): fetches a farm's forecast when none is stored


def menu_button(S: dict) -> tuple[str, str]:
    return ("cmd_help", "☰ " + S["menu_btn"])


def _ask_code(con, S: dict, body: str | None = None) -> dict:
    """Asks for the join code. Nobody should be stuck here: without a code there is always the demo farm."""
    body = body or S["ask_code"]
    if not _farm_by_code(con, DEMO_CODE):
        return text(body)
    return buttons(body + "\n\n" + S["no_code"], [("try_demo", S["try_demo"])])


def _own_demo(con, u, demo):
    """Everyone who tries the bot gets a copy of the demo farm, so two people never see or change each other's numbers."""
    fid = f"demo_{u['user_id']}"
    con.execute("INSERT OR IGNORE INTO farms(farm_id, irrigation_method, usual_minutes, pools, flow_lpm, emitters_per_palm, demo_of, created_at) VALUES (?,?,?,?,?,?,?,?)",
                (fid, demo["irrigation_method"], demo["usual_minutes"], demo["pools"], demo["flow_lpm"], demo["emitters_per_palm"], demo["farm_id"], db.now()))
    if not con.execute("SELECT 1 FROM readings WHERE farm_id=?", (fid,)).fetchone():
        now = datetime.now(UTC)
        for i, ec in enumerate(DEMO_PAST):
            con.execute("INSERT INTO readings(farm_id, user_id, ec_ms_cm, source, confirmed, taken_at) VALUES (?,?,?,'example',1,?)",
                        (fid, u["user_id"], ec, (now - timedelta(days=7 * (len(DEMO_PAST) - i))).isoformat(timespec="seconds")))
    return con.execute("SELECT * FROM farms WHERE farm_id=?", (fid,)).fetchone()


def _after_advice(con, u, S: dict, before) -> list[dict]:
    """One more message when it is useful: the tour for someone trying the demo (once), or the question whether
    last week's advice was tried. That answer is what lets the farm's own record show which advice helped."""
    if before is None:
        if _farm(con, u)["demo_of"]:
            return [buttons(S["demo_next2"], [("demo_alert", S["btn_alert"]), ("cmd_farm", S["menu"]["farm"]), ("cmd_alerts", S["menu"]["alerts"])])]
        return []
    age = (datetime.now(UTC) - datetime.fromisoformat(before["sent_at"])).days
    if before["followed"] or not C()["design_parameters"]["follow_min_days"] <= age or before["action_code"] == "ASK_READING":
        return []
    db.set_state(con, u["user_id"], "ready", {"follow": before["id"]})
    return [buttons(S["follow"], [("f_yes", S["fyes"]), ("f_no", S["fno"]), ("f_prob", S["fprob"])])]


def why_message(a: adv.Advice, lang: str) -> dict:
    m = listenable(render_why(a, strings(lang)), lang, lambda T: render_why(a, T).replace(" dS/m", ""))
    m["buttons"] += [("cmd_last", strings(lang)["menu"]["last"]), menu_button(strings(lang))]
    return m


LOSS = ("", "0–10%", "10–25%", "25–50%", "50%+")        # FAO 29, Table 4, date palm: yield 100, 90, 75, 50 % at 2.7, 4.5, 7.3, 12 dS/m


def render_why(a: adv.Advice, S: dict) -> str:
    """The reasons behind one piece of advice, from the numbers that were used for it."""
    lines = []
    if a.ec is not None and a.band is not None:
        lines.append(S["why_loss"].format(ec=fmt(a.ec), loss=LOSS[a.band]) if a.band else S["why_ok"].format(ec=fmt(a.ec)))
    if a.block:
        lines.append(S["why_stress"].format(block=a.block.split("_")[-1]))
    if a.code in ("LEACH", "STRESS_SALT") and a.pct:
        lines.append(S["why_leach"].format(pct=a.salt_pct or a.pct))
    if a.code == "DRAIN":
        lines.append(S["why_drain"])
    if a.etc_this and a.etc_last:
        lines.append(S["why_weather"].format(now=round(a.etc_this), last=round(a.etc_last)))
    return "\n\n".join([*lines, S["why_src"]])


def trend_of(values: list[float]) -> str | None:
    """Is the water getting saltier? The middle of all week-to-week slopes, so one odd reading cannot decide it."""
    n, d = len(values), C()["design_parameters"]
    if n < d["trend_min_readings"]:
        return None
    slopes = sorted((values[j] - values[i]) / (j - i) for i in range(n) for j in range(i + 1, n))
    k = len(slopes)
    mid = (slopes[k // 2] + slopes[~(k // 2)]) / 2
    change = mid * (n - 1) / (sum(values) / n) * 100
    return "up" if change >= d["trend_change_pct"] else "down" if change <= -d["trend_change_pct"] else "flat"


def menu(S: dict) -> dict:
    """Everything the bot can do, one tap away (WhatsApp lists hold ten rows)."""
    return {"type": "list", "body": S["help"], "button": S["menu_btn"], "rows": [(f"cmd_{k}", v) for k, v in S["menu"].items()]}


def _save_pest(con, u, S: dict, photo: str, note: str) -> list[dict]:
    """Keep what was seen. The photo stays with WhatsApp (its id is valid for 30 days); the bot never diagnoses it."""
    con.execute("INSERT INTO pest_reports(farm_id, user_id, photo, note, created_at) VALUES (?,?,?,?,?)", (u["farm_id"], u["user_id"], photo, (note or "")[:500], db.now()))
    db.set_state(con, u["user_id"], "ready")
    return [sticker("careful.webp"), text(S["pest_saved"])]


def greet_buttons(S: dict, unit: str | None) -> dict:
    """Hello to a farmer who has joined: their language and meter unit, with buttons to change either."""
    return buttons(S["greet"].format(lang=S["lang_name"], unit=S["units"].get(unit or "", "–")),
                   [("cmd_language", S["btn_language"]), ("cmd_units", S["btn_units"]), ("cmd_help", S["btn_help"])])


def _join_prompt(state: str, S: dict, con) -> dict:
    """The question of a sign-up step, asked again (after a language switch, a greeting or a call for help)."""
    if state == "join_code":
        return _ask_code(con, S)
    if state == "join_method":
        return _method_list(S)
    if state == "join_minutes":
        return text(S["ask_minutes"])
    if state == "join_pools":
        return buttons(S["ask_pools"], [("pools_yes", S["yes"]), ("pools_no", S["no"])])
    if state == "join_role":
        return role_buttons(S)
    if state == "join_animals":
        return animal_buttons(S)
    return unit_buttons(S, S["ask_unit"])


def role_buttons(S: dict) -> dict:
    """The bot's two jobs: watering advice for whoever tests the water, plus satellite alerts for whoever runs the farm."""
    return _ask(S["ask_role"], [("role_worker", S["role_worker"]), ("role_owner", S["role_owner"])], _code(S), lambda T: T["ask_role"])


def animal_buttons(S: dict) -> dict:
    return _ask(S["ask_animals"], [("animals_yes", S["yes"]), ("animals_no", S["no"])], _code(S), lambda T: T["ask_animals"])


def _code(S: dict) -> str:
    """The language code of a set of strings."""
    return next(l for l in LANGS if strings(l)["lang_name"] == S["lang_name"])


def _save_animals(con, u, has: bool) -> None:
    con.execute("UPDATE farms SET livestock=? WHERE farm_id=?", (int(has), u["farm_id"]))


def _joined(con, u, S: dict, owner: bool) -> list[dict]:
    db.set_state(con, u["user_id"], "ready")
    farm = _farm(con, u)
    unit = farm["meter_unit"]
    body = S["joined"].format(unit=S["units"].get(unit or "", "–"))
    out = [sticker("meter.webp"), text(body) if farm["demo_of"] else buttons(body, [("cmd_read", S["menu"]["read"]), menu_button(S)])]
    if u["pending_field"]:          # they came from "Get alerts for this field" on the map
        out += _from_map(con, u, S, u["pending_field"])
        con.execute("UPDATE users SET pending_field=NULL WHERE user_id=?", (u["user_id"],))
    if owner:
        out.append(farm_check(con, u, S, 1))
    if farm["demo_of"]:             # show the next step, so nobody has to guess what to type
        out.append(buttons(S["demo_next"], [("demo_read", f"💧 {DEMO_READING[unit]} {UNIT_SHORT[unit]}"), ("demo_alert", S["btn_alert"]), menu_button(S)]))
    return out


def short_day(iso: str) -> str:
    """19/12: digits only, so it reads the same in every language."""
    return f"{int(iso[8:10])}/{int(iso[5:7])}"


def weather_lines(con, farm_id: str, S: dict) -> list[str]:
    """One line per coming hazard, from the last forecast run."""
    rows = con.execute("SELECT kind, day, value FROM hazards WHERE farm_id=? AND day>=? ORDER BY day", (farm_id, date.today().isoformat())).fetchall()
    return [S["w_" + r["kind"]].format(day=short_day(r["day"]), v=round(r["value"])).split("\n")[0] for r in rows if r["kind"] != "pest"]


def _role_of(msg: Inbound, S: dict) -> str | None:
    if msg.id in ("role_worker", "role_owner"):
        return msg.id[5:]
    w = norm(parse.normalise(msg.text))
    return {"1": "worker", "2": "owner", "worker": "worker", "owner": "owner", "manager": "owner",
            norm(S["role_worker"]): "worker", norm(S["role_owner"]): "owner"}.get(w)


_FIELD = re.compile(r"\bfields?\s*:?\s*([a-z]\d{3,5}(?:[\s,+]+[a-z]\d{3,5})*)\b", re.I)
MAX_FIELDS = 40         # as on the map


def _fields_in(t: str) -> list[str]:
    """The field numbers in "FIELD f3284" or, for a farm of several fields, "FIELD f3284 f3349"."""
    m = _FIELD.search(parse.normalise(t or ""))
    return list(dict.fromkeys(re.findall(r"[a-z]\d{3,5}", m.group(1).lower())))[:MAX_FIELDS] if m else []


def _from_map(con, u, S: dict, note: str) -> list[dict]:
    """What the website map sent: field numbers to link, a drawn boundary to keep, or both."""
    line = boundary.CODE.search(note)
    ids, out = re.findall(r"\b[a-z]\d{3,5}\b", note[:line.start()] if line else note), []
    if line:
        pts = boundary.decode(line.group(1))
        if pts:
            con.execute("UPDATE farms SET boundary=?, boundary_at=? WHERE farm_id=?", (line.group(1).lower(), db.now(), u["farm_id"]))
        out.append(text(S["bnd_ok"].format(ha=f"{boundary.hectares(pts):.1f}") if pts else S["bnd_bad"]))
    if ids:
        out.append(_link_fields(con, u, S, ids))
    return out


def _link_fields(con, u, S: dict, ids: list[str]) -> dict:
    """One answer for all of them: one line per field, the first ten in full."""
    lines = [_link_field(con, u, S, i)["body"] for i in ids]
    return text("\n".join(lines[:10] + ([f"… +{len(lines) - 10}"] if len(lines) > 10 else [])))


def _link_field(con, u, S: dict, field_id: str) -> dict:
    from advisor import alerts
    fields = alerts.read_blocks()
    if field_id not in fields:
        return text(S["field_missing"].format(block=field_id))
    row = con.execute("SELECT farm_id FROM blocks WHERE block_id=?", (field_id,)).fetchone()
    other = con.execute("SELECT demo_of FROM farms WHERE farm_id=?", (row["farm_id"],)).fetchone() if row else None
    if row and row["farm_id"] != u["farm_id"] and not (other and other["demo_of"]):      # a demo never blocks a field's real owner
        return text(S["field_taken"].format(block=field_id))
    alerts.link(con, u["farm_id"], [field_id], fields)
    alerts.sync(con, {field_id: fields[field_id]})
    return text(S["field_added"].format(block=field_id))


def farm_check(con, u, S: dict, alerts_on) -> dict:
    """What the satellite says about this farm's fields today, and a button to switch alerts on or off."""
    from advisor import alerts
    toggle = [("alerts_off", S["btn_alerts_off"])] if alerts_on else [("alerts_on", S["btn_alerts_on"])]
    ids = [r["block_id"] for r in con.execute("SELECT block_id FROM blocks WHERE farm_id=? ORDER BY block_id", (u["farm_id"],))]
    fields = alerts.read_blocks() if ids else {}
    known = [fields[i] for i in ids if i in fields]
    note = "\n\n".join(["\n".join(x) for x in [weather_lines(con, u["farm_id"], S)] if x] + [S["alerts_on"] if alerts_on else S["alerts_off"]])
    if not known and _farm(con, u)["demo_of"]:      # the demo farm has two example fields: one weak, one normal
        lines = [S["sat_title"].format(date=short_day(date.today().isoformat())), S["sat_weak"].format(block="demo2"), S["sat_ok"].format(block="demo1")]
        return buttons("\n".join(lines) + "\n\n" + note, [*toggle, ("demo_alert", S["btn_alert"]), menu_button(S)])
    if not known:
        lang = u["language"] or "en"
        return buttons(S["no_fields"].format(url=site_url(lang) + "dashboard/") + "\n\n" + note, [*toggle, menu_button(S)])
    order = {"flag": 0, "gone": 0, "normal": 1, "unknown": 2}
    known.sort(key=lambda p: order.get(p["status"], 2))
    word = {"flag": "sat_weak", "gone": "sat_weak", "normal": "sat_ok"}
    lines = [S[word.get(p["status"], "sat_unknown")].format(block=p["id"]) for p in known[:10]]
    day = max((p["pass"] for p in known if p.get("pass")), default=None)
    return buttons("\n".join([S["sat_title"].format(date=short_day(day) if day else "–"), *lines]) + "\n\n" + note, [*toggle, menu_button(S)])


def unit_buttons(S: dict, body: str) -> dict:
    """The three meter units (WhatsApp allows three buttons): dS/m or mS/cm, µS/cm, ppm (TDS)."""
    return buttons(body, [(f"unit_{k}", S["units"][k]) for k in parse.UNITS])


def _unit_of(msg: Inbound, digits: bool = True) -> str | None:
    """A tapped unit button, or the unit typed in words ("uS", "ppm", "mS/cm") or (digits=True) as 1, 2, 3."""
    if msg.id.startswith("unit_") and msg.id[5:] in parse.UNITS:
        return msg.id[5:]
    w = norm(parse.normalise(msg.text)).replace(" ", "").replace("μ", "µ")
    if not digits and w in {"1", "2", "3"}:
        return None
    if w in {"1", "ds/m", "dsm", "ds", "ms/cm", "mscm", "ms", "dsmormscm", "ds/mormscm"}:
        return "ds_m"
    if w in {"2", "µs/cm", "µscm", "µs", "us/cm", "uscm", "us", "micro", "microsiemens"}:
        return "us_cm"
    if w in {"3", "ppm", "tds", "ppm(tds)", "ppmtds"}:
        return "ppm"
    return None


def reading_echo(raw: str, ec: float, unit: str) -> str:
    """5.2 dS/m, or 5200 µS/cm = 5.2 dS/m. Units stay in Latin letters, as on the meter. No brackets: in Arabic
    and Urdu text a bracket at the end of a Latin run is drawn on the wrong side."""
    shown = fmt(float(raw))
    return f"{fmt(ec)} dS/m" if unit == "ds_m" else f"{shown} {UNIT_SHORT[unit]} = {fmt(ec)} dS/m"


UNIT_SHORT = {"ds_m": "dS/m", "us_cm": "µS/cm", "ppm": "ppm"}


def _reading_reply(con, u, S: dict, typed: str, unit: str, checked: bool = False) -> list[dict]:
    """A number from the farmer, read in the farm's unit. Echo it in both units and ask Yes / No. A value that is
    implausible once converted shows the unit buttons again (unless the farmer just re-picked the unit for this
    very number: then it is theirs to confirm)."""
    w = parse.water(typed, unit)
    if w.status == "zero":
        db.set_state(con, u["user_id"], "ready")
        return [text(S["reading_zero"])]
    if w.status == "too_long":
        db.set_state(con, u["user_id"], "ready")
        return [text(S["out_of_range"])]
    if w.status in ("high", "low") and not checked:
        db.set_state(con, u["user_id"], "unit_check", {"text": typed})
        return [unit_buttons(S, S[f"unit_{w.status}"].format(reading=reading_echo(w.raw, w.ec, unit)))]
    db.set_state(con, u["user_id"], "confirm", {"ec": w.ec, "raw": w.raw, "unit": unit})
    return [sticker("check.webp"), buttons(S["confirm"].format(reading=reading_echo(w.raw, w.ec, unit)),
                                           [("r_yes", S["yes"]), ("r_no", S["no"])])]


def _set_lang_and_intro(con, u, l: str) -> list[dict]:
    con.execute("UPDATE users SET language=? WHERE user_id=?", (l, u["user_id"]))
    db.set_state(con, u["user_id"], "join_consent")
    S = strings(l)
    intro = listenable(S["intro"].format(url=site_url(l)), l, lambda T: T["intro"].format(url=""))
    return [sticker("welcome.webp"), intro, _consent(S, l)]


def _consent(S: dict, lang: str) -> dict:
    return _ask(S["consent"], [("consent_yes", S["agree"]), ("consent_no", S["disagree"])], lang, lambda T: T["consent"])


def _ask(body: str, items: list[tuple[str, str]], lang: str, spoken) -> dict:
    """A question with two answers and 🔊 Listen: what somebody agrees to must not depend on reading well."""
    m = listenable(body, lang, spoken)
    m["buttons"] = items + m["buttons"]
    return m


def _lang_from_text(t: str, S: dict | None = None) -> str | None:
    """A language named in words. S: the strings of the language in use; its own word for "no" is an answer,
    not a language ("hindi" is Tagalog for "no")."""
    # Names only, never bare codes: "Hi" is a greeting, not a request for Hindi (code "hi").
    t = norm(t)
    if S and t == norm(S["no"]):
        return None
    for l in LANGS:
        if t == norm(strings(l)["lang_name"]):
            return l
    return {"english": "en", "hindi": "hi", "arabic": "ar", "urdu": "ur", **{str(i): l for i, l in enumerate(LANGS, 1)},
            "bengali": "bn", "bangla": "bn", "malayalam": "ml", "pashto": "ps", "pushto": "ps",
            "tagalog": "fil", "filipino": "fil", "pilipino": "fil", "nepali": "ne", "tamil": "ta", "telugu": "te",
            "انجليزي": "en", "إنجليزي": "en", "عربي": "ar", "العربية": "ar", "اردو": "ur", "أردو": "ur",
            "हिंदी": "hi", "हिन्दी": "hi", "इंग्लिश": "en", "angrezi": "en", "انگریزی": "en"}.get(t)


def _is_yes(t: str, S: dict) -> bool:
    w = norm(t)
    return w in YES or w in {norm(S["yes"]), norm(S["agree"])}


def _is_no(t: str, S: dict) -> bool:
    w = norm(t)
    return w in NO or w == norm(S["no"])


def _lang_list(S: dict, intro: bool = True) -> dict:
    """The language list. The first time it carries a one-line intro in each language; later only the question."""
    return {"type": "list", "body": S["pick_lang"] if intro else S["pick_lang"].split("\n\n")[-1], "button": "Language · भाषा",
            "rows": [(f"lang_{l}", strings(l)["lang_name"]) for l in LANGS[:LIST_LANGS]]
            + [("lang_more", " · ".join(strings(l)["lang_name"] for l in LANGS[LIST_LANGS:]))]}


def _farm_by_code(con, t: str):
    """Forgiving: "demo1", "DEMO 1", "code: DEMO-1" and local digits all find DEMO1."""
    flat = re.sub(r"[^A-Z0-9]", "", parse.normalise(t).upper())
    for row in con.execute("SELECT * FROM farms WHERE join_code IS NOT NULL"):
        if row["join_code"].upper() in (flat, flat.removeprefix("CODE")):
            return row
    return None


def _method_from_text(t: str) -> str | None:
    w = norm(t)
    keys = list(strings("en")["methods"])
    if w in {"1", "2", "3", "4"}:
        return keys[int(w) - 1]
    for l in LANGS:
        for k, name in strings(l)["methods"].items():
            if w in {k, norm(name)} or w in norm(name).split(" "):
                return k
    return None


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
    past = con.execute("SELECT * FROM readings WHERE farm_id=? AND confirmed=1 ORDER BY id DESC LIMIT 8", (u["farm_id"],)).fetchall()[::-1]
    r = past[-1] if past else None
    out = S["my_farm"].format(farm="DEMO" if f["demo_of"] else f["farm_id"], method=S["methods"].get(f["irrigation_method"] or "", "?"),
                               unit=S["units"].get(f["meter_unit"] or "", "?"),
                               minutes=fmt(f["usual_minutes"] or 0),
                               ec=f"{fmt(r['ec_ms_cm'])} dS/m" if r else S["no_reading_yet"],
                               date=short_day(r["taken_at"]) if r else "–")
    if past:
        values = [p["ec_ms_cm"] for p in past]
        out += "\n\n" + S["hist"].format(list=" → ".join(f"{v:.1f}" for v in values)) + "\n" + S[f"trend_{trend_of(values) or 'more'}"]
    return out + ("\n\n" + S["test_note"] if f["demo_of"] else "")


def farm_week(con, farm_id: str, today: date) -> adv.FarmWeek:
    f = con.execute("SELECT * FROM farms WHERE farm_id=?", (farm_id,)).fetchone()
    r = con.execute("SELECT * FROM readings WHERE farm_id=? AND confirmed=1 ORDER BY id DESC LIMIT 1", (farm_id,)).fetchone()
    place = f["demo_of"] or farm_id          # a demo copy uses the demo farm's weather
    if fresh_weather:
        fresh_weather(con, place, today)
    w = {row["date"]: row for row in con.execute(
        "SELECT * FROM weather WHERE farm_id=? AND date BETWEEN ? AND ?",
        (place, (today - timedelta(days=7)).isoformat(), (today + timedelta(days=6)).isoformat()))}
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
    """The week's action, the test-version note, and buttons: 🔊 Listen, 💡 Why?, menu."""
    S = strings(lang)
    m = listenable(render_advice(a, S, farm) + "\n\n" + S["test_note"], lang,
                   lambda T: render_advice(a, T, farm, spoken=True) + "\n" + T["test_note"])
    m["buttons"] += ([("cmd_why", S["btn_why"])] if a.code != "ASK_READING" else []) + [menu_button(S)]
    return m


# How salty, at a glance: FAO 29 bands from "no loss" to "above the safe limit".
DOTS, DOT_CODES = "🟢🟡🟠🔴⛔", {"LEACH", "DRAIN", "REFER", "STRESS_SALT", "STEADY"}


def render_advice(a: adv.Advice, S: dict, farm, spoken: bool = False) -> str:
    """The week's advice. Written, the salt number carries its unit (dS/m), so a farmer who typed µS/cm or ppm
    sees which number the advice is about; spoken, just the number."""
    ec = a.ec
    shown = "?" if ec is None else fmt(ec) if spoken else f"{fmt(ec)} dS/m"
    dot = "" if spoken or a.band is None or a.code not in DOT_CODES else DOTS[a.band] + " "
    lines = [dot + S["advice"][a.code].format(ec=shown, pct=abs(a.pct), block=(a.block or "").split("_")[-1])]
    if a.minutes and a.pct:
        lines.append(S["dose"].format(minutes=a.minutes, usual=fmt(farm["usual_minutes"])))
        if a.litres_per_palm:
            lines.append(S["dose_litres"].format(litres=int(a.litres_per_palm)))
    if a.salt_pct and a.pct > a.salt_pct:
        lines.append(S["also_hot"])
    if a.code == "REFER":
        lines.append("☎️ 800555 (ADAFSA)")        # Abu Dhabi Government's contact centre, as in the palm pest message
    if a.hot_day:
        lines.append(S["hot_day"])
    return "\n".join(lines)
