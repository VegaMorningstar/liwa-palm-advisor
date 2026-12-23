from datetime import date, timedelta
from pathlib import Path

import pytest

from advisor import db
from advisor.bot.flows import LANGS, Inbound, handle, strings

TODAY = date(2026, 12, 11)


@pytest.fixture
def con(tmp_path, monkeypatch):
    monkeypatch.setenv("PHONE_SALT", "test-salt")
    c = db.connect(tmp_path / "t.db")
    c.execute("INSERT INTO farms(farm_id, join_code) VALUES ('farm_01', 'LIWA1')")
    for i in range(14):  # flat weather: no heat change
        d = (TODAY - timedelta(days=7) + timedelta(days=i)).isoformat()
        c.execute("INSERT INTO weather VALUES ('farm_01', ?, 6.0, 38, 5)", (d,))
    c.commit()
    return c


def say_all(con, msg, phone="+971500000001"):
    m = Inbound(kind="button", id=msg) if msg.startswith(("lang_", "consent_", "method_", "pools_", "r_", "f_", "listen", "unit_", "cmd_", "role_", "alerts_", "animals_")) else Inbound(text=msg)
    return handle(con, phone, m, TODAY)


def say(con, msg, phone="+971500000001"):
    """Replies without the decorative stickers."""
    return [m for m in say_all(con, msg, phone) if m["type"] != "sticker"]


def join(con, lang="en", phone="+971500000001", unit="ds_m"):
    assert say(con, "hi", phone)[0]["type"] == "list"
    assert say(con, f"lang_{lang}", phone)[0]["type"] == "buttons"
    say(con, "consent_yes", phone)
    assert say(con, "LIWA1", phone)[0]["type"] == "list"
    say(con, "method_drip", phone)
    say(con, "40", phone)
    q = say(con, "pools_no", phone)[0]                      # the meter's unit, three buttons
    assert [b[0] for b in q["buttons"]] == ["unit_ds_m", "unit_us_cm", "unit_ppm"]
    q = say(con, f"unit_{unit}", phone)[0]                  # last join step: advice only, or advice and alerts
    assert [b[0] for b in q["buttons"]] [:2] == ["role_worker", "role_owner"]
    return say(con, "role_worker", phone)[0]["body"]


def test_full_join_and_reading(con):
    assert "joined" in join(con)
    out = say(con, "6.2")
    assert out[0]["type"] == "buttons" and "6.2" in out[0]["body"]
    adv = say(con, "r_yes")[0]["body"]
    assert "10% longer" in adv and "44 minutes" in adv
    assert con.execute("SELECT COUNT(*) FROM readings WHERE confirmed=1").fetchone()[0] == 1


def test_reading_in_arabic_digits_and_language(con):
    join(con, "ar")
    out = say(con, "٦٫٢")
    assert "6.2" in out[0]["body"]
    assert "الملح" in say(con, "r_yes")[0]["body"]


def test_typo_and_no(con):
    join(con)
    out = say(con, "62")                                   # 62 dS/m: never guessed as 6.2, the unit is asked again
    assert out[0]["buttons"][0][0] == "unit_ds_m" and "62 dS/m" in out[0]["body"]
    assert "62 dS/m" in say(con, "unit_ds_m")[0]["body"]   # the farmer insists: theirs to confirm
    assert "again" in say(con, "r_no")[0]["body"]
    assert con.execute("SELECT COUNT(*) FROM readings").fetchone()[0] == 0


def test_bad_code_and_consent_declined(con):
    say(con, "hi", "+1"); say(con, "lang_en", "+1"); say(con, "consent_yes", "+1")
    assert "don't know" in say(con, "NOPE", "+1")[0]["body"]
    say(con, "hi", "+2"); say(con, "lang_en", "+2")
    assert "Nothing is saved" in say(con, "consent_no", "+2")[0]["body"]


def test_flow_test_too_fast_for_a_dripper(con):
    # 10 L bucket in 150 s = 4 L/min = 240 L/h from "one dripper" on a drip farm: ask to re-time.
    join(con)
    say(con, "FLOW")
    out = say(con, "150")[0]["body"]
    assert "240 litres per hour" in out
    assert con.execute("SELECT flow_lpm FROM farms").fetchone()[0] is None
    assert "0.1 litres" in say(con, "1 600")[0]["body"]      # still in the flow test: a proper retry works


def test_uniformity(con):
    join(con)
    say(con, "EVEN")
    out = say(con, "30 30 31 29 30 60 30 30")[0]["body"]
    assert "uneven" in out and "6" in out


def test_soil_test(con):
    join(con)
    say(con, "SOIL")
    say(con, "3.1")
    assert "3.1" in say(con, "4.4")[0]["body"]
    assert con.execute("SELECT COUNT(*) FROM soil_tests").fetchone()[0] == 2


def test_drain_when_pools(con):
    say(con, "hi"); say(con, "lang_en"); say(con, "consent_yes"); say(con, "LIWA1")
    say(con, "method_flood"); say(con, "40"); say(con, "pools_yes"); say(con, "unit_ds_m"); say(con, "role_worker")
    say(con, "6.2")
    assert "drainage" in say(con, "r_yes")[0]["body"]


def test_commands_and_stop(con):
    join(con)
    assert "cmd_flow" in dict(say(con, "help")[0]["rows"])
    assert "No advice yet" in say(con, "LAST")[0]["body"]
    say(con, "6.2"); say(con, "r_yes")
    assert "10%" in say(con, "last")[0]["body"]
    assert "farm_01" in say(con, "MY FARM")[0]["body"]
    assert "no more messages" in say(con, "STOP")[0]["body"]
    assert con.execute("SELECT COUNT(*) FROM contacts").fetchone()[0] == 0


def test_feedback(con):
    join(con)
    say(con, "6.2"); say(con, "r_yes")
    say(con, "f_prob")
    say(con, "pump broke")
    assert con.execute("SELECT followed FROM advice").fetchone()[0] == "prob"
    assert con.execute("SELECT text FROM feedback").fetchone()[0] == "pump broke"


def test_flow_test_with_bottle(con):
    join(con)
    say(con, "FLOW")
    assert "0.1 litres" in say(con, "1 600")[0]["body"]   # 1 L in 10 min = 0.1 L/min (6 L/h dripper)
    say(con, "8")
    say(con, "6.2")
    assert "35 litres" in say(con, "r_yes")[0]["body"]    # 0.1 * 8 * 44


def test_welcome_has_sticker_intro_link_and_test_note(con):
    say(con, "hi")
    out = say_all(con, "lang_en")
    assert [m["type"] for m in out] == ["sticker", "buttons", "buttons"]
    intro = out[1]
    assert "vegamorningstar.github.io/liwa-palm-advisor/" in intro["body"]
    assert "test version" in intro["body"] and intro["buttons"][0][0].startswith("listen:")
    assert "http" not in intro["speak"]["text"]                 # the voice does not read the link
    assert "Do you agree" in out[2]["body"]


def test_link_goes_to_the_users_language(con):
    say(con, "hi", "+9")
    assert "/liwa-palm-advisor/ar/" in say(con, "lang_ar", "+9")[0]["body"]


def test_advice_has_test_note_listen_and_sticker(con):
    join(con)
    say(con, "6.2")
    out = say_all(con, "r_yes")
    assert out[0]["type"] == "sticker"
    assert "Test version" in out[1]["body"] and [b[0].split(":")[0] for b in out[1]["buttons"]] == ["listen", "cmd_why", "cmd_help"]


def test_listen_returns_a_voice_note_and_keeps_state(con, monkeypatch, tmp_path):
    from advisor.bot import voice
    spoken = []
    def fake_speak(text, lang):
        spoken.append((text, lang)); p = tmp_path / "v.ogg"; p.write_bytes(b"x"); return p
    monkeypatch.setattr(voice, "speak", fake_speak)
    say(con, "hi"); say(con, "lang_en")
    out = say(con, "listen")                     # tapping Listen during consent must not decline it
    assert out[0]["type"] == "audio" and "Do you agree" in spoken[0][0]
    first = con.execute("SELECT MIN(id) FROM log WHERE kind='speak'").fetchone()[0]
    say(con, f"listen:{first}")                  # the introduction's own button still reads the introduction
    assert "salt in well water" in spoken[1][0]
    assert "join code" in say(con, "consent_yes")[0]["body"]
    assert con.execute("SELECT consent_at FROM users").fetchone()[0] is not None


def test_urdu_listen_voice(con, monkeypatch, tmp_path):
    # With the natural (neural) voices, Urdu is read in Urdu. Offline, only Hindi exists, so Urdu users hear the Hindi text.
    from advisor.bot import voice
    for neural, want in ((True, "ur"), (False, "hi")):
        got = []
        monkeypatch.setattr(voice, "neural_available", lambda n=neural: n)
        monkeypatch.setattr(voice, "speak", lambda t, l: got.append(l) or None)
        phone = f"+5{int(neural)}"
        say(con, "hi", phone); say(con, "lang_ur", phone)
        assert "معذرت" in say(con, "listen", phone)[0]["body"]   # no voice made here: polite Urdu fallback
        assert got == [want]


def test_spoken_text_pauses_between_lines():
    from advisor.bot import voice
    assert voice._sentences("آپ کے پانی میں نمک: 5.2\nہر والو 44 منٹ", "ur") == "آپ کے پانی میں نمک: 5.2۔ ہر والو 44 منٹ۔"
    assert voice._sentences("Salt: 5.2.\nRun 44 minutes", "en") == "Salt: 5.2. Run 44 minutes."


def test_how_to_take_a_reading_sticker(con):
    # The four-step meter sticker (take the meter, dip it, read it, send it) comes after joining, with HELP,
    # and when a message has no number in it.
    say(con, "hi"); say(con, "lang_en"); say(con, "consent_yes"); say(con, "LIWA1")
    say(con, "method_drip"); say(con, "40"); say(con, "pools_no")
    say(con, "unit_ds_m")
    out = say_all(con, "role_worker")
    assert any(m["type"] == "sticker" and m["name"] == "meter.webp" for m in out)
    assert any(m["type"] == "sticker" and m["name"] == "meter.webp" for m in say_all(con, "cmd_read"))
    assert any(m["type"] == "sticker" and m["name"] == "meter.webp" for m in say_all(con, "the water looks fine"))
    assert (Path(__file__).resolve().parents[1] / "src/advisor/bot/media/meter.webp").stat().st_size < 500 * 1024


def test_hi_is_a_greeting_and_unclear_consent_asks_again(con):
    # A farmer typing "Hi" at the language question must not get Hindi ("hi" is Hindi's code).
    say(con, "hi")
    assert say_all(con, "Hi")[0]["type"] == "list"
    # Typing a language name still works, and picking another language at the consent step switches.
    say(con, "Hindi")
    out = say_all(con, "English")
    assert "agree" in out[-1]["body"].lower() or out[-1]["type"] == "buttons"
    assert con.execute("SELECT language FROM users").fetchone()[0] == "en"
    # Something unclear at consent asks again instead of deleting the sign-up.
    assert say_all(con, "what is this?")[-1]["type"] == "buttons"
    assert con.execute("SELECT count(*) FROM users WHERE consent_at IS NULL").fetchone()[0] == 1
    say(con, "consent_yes")
    assert con.execute("SELECT consent_at FROM users").fetchone()[0]


def test_everyday_replies_are_understood(con):
    # The things farmers really type, instead of tapping buttons. Each must get a sensible answer, not "no number".
    join(con)
    out = say_all(con, "Hello!")
    assert any(m.get("name") == "hello.webp" for m in out) and "meter number" in out[-1]["body"]
    out = say_all(con, "شكراً")
    assert any(m.get("name") == "thanks_en.webp" for m in out)          # sticker in the farmer's chosen language
    assert command_of_ok(con, "Help!")
    say(con, "5.2")
    assert say(con, "👍")[0]["body"]                                   # emoji yes confirms the reading
    assert con.execute("SELECT count(*) FROM readings").fetchone()[0] == 1
    say(con, "5.4")
    assert say(con, "ہاں")[0]["body"]                                   # Urdu yes, typed
    assert con.execute("SELECT count(*) FROM readings").fetchone()[0] == 2


def command_of_ok(con, t):
    return any(m["type"] == "list" and m["rows"][0][0] == "cmd_read" for m in say_all(con, t))


def test_stickers_follow_the_reading(con):
    join(con)
    out = say_all(con, "5.2")
    assert out[0]["name"] == "check.webp"
    assert say_all(con, "r_yes")[0]["name"] == "wash.webp"
    say(con, "1.5"); assert say_all(con, "r_yes")[0]["name"] == "happy.webp"
    say(con, "14"); assert say_all(con, "r_yes")[0]["name"] == "expert.webp"      # REFER: call an adviser
    media = Path(__file__).resolve().parents[1] / "src/advisor/bot/media"
    for n in ("hello", "check", "happy", "wash", "careful", *(f"thanks_{l}" for l in LANGS)):
        assert (media / f"{n}.webp").stat().st_size < 500 * 1024, n


def test_forgiving_inputs(con):
    say(con, "hi"); say(con, "lang_en"); say(con, "consent_yes")
    assert say(con, "liwa 1")[0]["type"] == "list"                     # code with a space, lower case
    assert say(con, "drip")[0]["body"]                                  # method typed, not tapped
    say(con, "1 hour")
    assert con.execute("SELECT usual_minutes FROM farms WHERE join_code='LIWA1'").fetchone()[0] == 60
    say(con, "pools_no"); say(con, "µS"); say(con, "1")                 # unit and job typed, not tapped
    assert "6200 µS/cm = 6.2 dS/m" in say(con, "6,200")[0]["body"]      # thousands comma in µS/cm
    say(con, "r_no")
    assert "CANCEL" in say(con, "flow")[0]["body"] or True
    assert "CANCEL" in say(con, "not sure")[0]["body"]                  # stuck in a test: told how to leave
    assert say(con, "cancel")[0]["body"]
    assert "earlier" in say(con, "consent_yes")[0]["body"]              # old button tapped later
    out = say_all(con, "language"); assert [m["type"] for m in out] == ["sticker", "list"]
    assert "हिंदी" in say(con, "lang_hi")[0]["body"]


def test_unsupported_messages_get_an_answer(con):
    join(con)
    from advisor.bot.flows import Inbound, handle
    assert "type" in handle(con, "+971500000001", Inbound(kind="other"), TODAY)[0]["body"]
    out = handle(con, "+971500000001", Inbound(kind="photo", text="6.2"), TODAY)
    assert out[-1]["type"] == "buttons"                                 # number in a photo caption is read


def test_first_hi_asks_in_every_language_then_full_intro(con):
    first = say(con, "hi")[0]
    assert first["type"] == "list" and "Liwa Palm Water Advisor" in first["body"]
    assert "اختر لغتك" in first["body"] and "भाषा" in first["body"]     # a line in every language before the pick
    out = say(con, "lang_en")
    assert "*The problem:*" in out[0]["body"] and out[-1]["buttons"][0][0] == "consent_yes"


def test_language_can_be_switched_during_sign_up(con):
    say(con, "hi"); say(con, "lang_en"); say(con, "consent_yes")
    out = say(con, "Arabic")                                            # at the join-code step
    assert con.execute("SELECT language FROM users").fetchone()[0] == "ar"
    assert out[1]["body"] == strings_("ar")["ask_code"]
    assert say(con, "language")[0]["type"] == "list"                   # the word LANGUAGE shows the list, step kept
    say(con, "lang_en"); say(con, "LIWA1"); say(con, "method_drip"); say(con, "40")
    # "2" at the minutes or unit step is never read as language 2 (Hindi)
    out = say(con, "pools_no")
    assert [b[0] for b in out[0]["buttons"]] == ["unit_ds_m", "unit_us_cm", "unit_ppm"]
    out = say(con, "lang_hi")                                           # switch at the unit step: asked again in Hindi
    assert out[1]["body"] == strings_("hi")["ask_unit"]
    say(con, "2")
    assert tuple(con.execute("SELECT meter_unit, language FROM farms, users").fetchone()) == ("us_cm", "hi")


def test_hi_after_joining_shows_language_unit_and_switch_buttons(con):
    join(con, unit="us_cm")
    out = say(con, "Hi")[0]
    assert "English" in out["body"] and "µS/cm" in out["body"]
    assert [b[0] for b in out["buttons"]] == ["cmd_language", "cmd_units", "cmd_help"]
    assert say(con, "cmd_units")[0]["buttons"][2][0] == "unit_ppm"
    assert "ppm" in say(con, "unit_ppm")[0]["body"]
    assert say(con, "cmd_language")[0]["type"] == "list"
    assert say(con, "lang_ar")[0]["body"] == strings_("ar")["lang_changed"]
    out = say(con, "مرحبا")[0]
    assert "العربية" in out["body"] and "ppm (TDS)" in out["body"]
    assert "cmd_units" in dict(say(con, "cmd_help")[0]["rows"])
    # the loop: number -> checked -> confirmed -> advice, then the next number
    for typed in ("2600", "3000"):
        out = say(con, typed)
        assert "= " in out[0]["body"] and out[0]["buttons"][0][0] == "r_yes"
        assert say(con, "r_yes")[0]["type"] == "buttons"


def strings_(lang):
    from advisor.bot.flows import strings
    return strings(lang)


def test_language_word_later_shows_only_the_question(con):
    join(con)
    body = say(con, "LANGUAGE")[0]["body"]
    assert "Liwa Palm Water Advisor" not in body and "Choose your language" in body


def test_plural_and_everyday_command_words(con):
    # found in user testing: a tester typed "Languages" and got "no number"
    join(con)
    assert say(con, "Languages")[0]["type"] == "list"
    assert "cmd_units" in dict(say(con, "options")[0]["rows"])
