"""Meter units: the farmer picks dS/m (= mS/cm), µS/cm or ppm (TDS) once, and every reading is converted to dS/m
before the unchanged FAO math. The same water must give the same advice whatever unit it was typed in."""
import json
from datetime import date, timedelta
from decimal import Decimal

import pytest

from advisor import db
from advisor.bot import parse
from advisor.bot.flows import Inbound, handle

TODAY = date(2026, 12, 11)
PHONE = "+971500000009"
TO_DSM = {"ds_m": Decimal(1), "us_cm": Decimal(1000), "ppm": Decimal(500)}   # typed number = dS/m x this


def typed(ds: str, unit: str) -> str:
    """What the farmer types for a dS/m value, in their unit (exact decimals: 5.2 -> 5200 µS/cm, 2600 ppm)."""
    v = Decimal(ds) * TO_DSM[unit]
    return format(v.normalize(), "f")


@pytest.fixture
def con(tmp_path, monkeypatch):
    monkeypatch.setenv("PHONE_SALT", "test-salt")
    c = db.connect(tmp_path / "t.db")
    # Exactly the LIWA1 farm Priority 13 was checked on: drip, 40 min, 4 drippers of 8 L/h, no pools.
    c.execute("INSERT INTO farms(farm_id, join_code, irrigation_method, usual_minutes, pools, flow_lpm, emitters_per_palm) "
              "VALUES ('farm_demo', 'LIWA1', 'drip', 40, 0, ?, 4)", (8 / 60,))
    for i in range(14):  # flat weather, 38 °C: no heat change, no hot-day line
        d = (TODAY - timedelta(days=7) + timedelta(days=i)).isoformat()
        c.execute("INSERT INTO weather VALUES ('farm_demo', ?, 6.0, 38, 5)", (d,))
    c.commit()
    return c


def send(con, msg, phone=PHONE):
    m = Inbound(kind="button", id=msg) if msg.startswith(("lang_", "consent_", "r_", "unit_", "role_")) else Inbound(text=msg)
    return [o for o in handle(con, phone, m, TODAY) if o["type"] != "sticker"]


def join(con, unit, lang="en", phone=PHONE):
    send(con, "hi", phone); send(con, f"lang_{lang}", phone); send(con, "consent_yes", phone)
    q = send(con, "LIWA1", phone)[0]
    assert q["type"] == "buttons" and [b[0] for b in q["buttons"]] == ["unit_ds_m", "unit_us_cm", "unit_ppm"]
    assert send(con, f"unit_{unit}", phone)[0]["buttons"][0][0] == "role_worker"
    return send(con, "role_worker", phone)[0]["body"]


def advice_for(con, text, phone=PHONE):
    """Send a reading, tap Yes; return (echo, advice text without the 🔊 button)."""
    echo = send(con, text, phone)[0]
    assert echo["buttons"] == [("r_yes", echo["buttons"][0][1]), ("r_no", echo["buttons"][1][1])], echo
    return echo["body"], send(con, "r_yes", phone)[0]["body"]


# ---------- the conversion itself ----------
def test_every_value_converts_exactly():
    # Every reading from 0.01 to 20.00 dS/m, typed in µS/cm and ppm, gives the identical float as typing it in dS/m.
    for n in range(1, 2001):
        ds = format((Decimal(n) / 100).normalize(), "f")
        want = float(ds)
        for unit in ("ds_m", "us_cm", "ppm"):
            w = parse.water(typed(ds, unit), unit)
            assert w.ec == want, (ds, unit, w)
    assert parse.water("2601", "ppm").ec == 5.202 and parse.water("176", "us_cm").ec == 0.176


def test_no_guessing_from_the_size_of_the_number():
    # 3000 means what the farmer's unit says: 3.0 dS/m as µS/cm, 6.0 dS/m as ppm.
    assert parse.water("3000", "us_cm").ec == 3.0 and parse.water("3000", "ppm").ec == 6.0
    assert parse.water("3000", "ds_m").status == "high"          # never silently divided by 1000
    assert parse.water("62", "ds_m").status == "high"            # never silently read as 6.2


def test_digits_commas_and_signs():
    assert parse.water("٥٢٠٠", "us_cm").ec == 5.2                # Arabic-Indic
    assert parse.water("۵۲۰۰", "us_cm").ec == 5.2                # Urdu (Extended Arabic-Indic)
    assert parse.water("५२००", "us_cm").ec == 5.2                # Devanagari
    assert parse.water("٥٬٢٠٠", "us_cm").ec == 5.2               # Arabic thousands separator
    assert parse.water("5,200", "us_cm").ec == 5.2               # thousands comma in µS/cm / ppm
    assert parse.water("2,600 ppm", "ppm").ec == 5.2
    assert parse.water("5,2", "ds_m").ec == 5.2                  # decimal comma in dS/m
    assert parse.water("٥٫٢", "ds_m").ec == 5.2
    assert parse.water("EC 5200 µS/cm", "us_cm").ec == 5.2
    for t in ("0", "0.0", "000", "-5", "−5.2", "-5200"):
        assert parse.water(t, "us_cm").status == "zero", t
    assert parse.water("1234567", "ppm").status == "too_long"
    assert parse.water("12345678", "ds_m").status == "too_long"
    assert parse.water("abc", "ds_m").status == "none"
    assert parse.water("20", "ds_m").status == "ok" and parse.water("20.01", "ds_m").status == "high"
    assert parse.water("0.1", "ds_m").status == "ok" and parse.water("0.09", "ds_m").status == "low"


# ---------- A: the full flow, one water, three units ----------
def test_a_same_water_same_advice_in_every_unit(con):
    got = {}
    for k, unit in enumerate(("ds_m", "us_cm", "ppm")):
        phone = f"+97150000010{k}"
        con.execute("UPDATE farms SET meter_unit=NULL")
        assert "joined" in join(con, unit, phone=phone)
        got[unit] = advice_for(con, typed("5.2", unit), phone)
    assert got["ds_m"][0] == "Got it: 5.2 dS/m. Is that right?"
    assert got["us_cm"][0] == "Got it: 5200 µS/cm = 5.2 dS/m. Is that right?"
    assert got["ppm"][0] == "Got it: 2600 ppm = 5.2 dS/m. Is that right?"
    # Priority 13 for 5.2 on LIWA1: +10%, 44 minutes, 23 litres per palm. Identical text from all three units.
    assert got["ds_m"][1] == got["us_cm"][1] == got["ppm"][1]
    assert "10% longer" in got["ds_m"][1] and "44 minutes" in got["ds_m"][1] and "23 litres" in got["ds_m"][1]
    rows = con.execute("SELECT ec_ms_cm, raw_value, raw_unit FROM readings ORDER BY id").fetchall()
    assert [tuple(r) for r in rows] == [(5.2, "5.2", "ds_m"), (5.2, "5200", "us_cm"), (5.2, "2600", "ppm")]


# ---------- B: band edges, and Priority 13's numbers ----------
P13 = {"2.0": ("STEADY", 0, 40, 21),   # usual time kept: no extra minutes shown
        "3.5": ("LEACH", 5, 42, 22), "5.2": ("LEACH", 10, 44, 23),
       "9.0": ("LEACH", 15, 46, 25), "13": ("REFER", 0, None, None)}
EDGES = ["2.69", "2.7", "4.49", "4.5", "7.29", "7.3", "11.99", "12"]


def stored_advice(con):
    return json.loads(con.execute("SELECT params_json FROM advice ORDER BY id DESC LIMIT 1").fetchone()[0])


@pytest.mark.parametrize("unit", ["ds_m", "us_cm", "ppm"])
def test_b_band_edges_and_priority_13(con, unit):
    join(con, unit)
    for ds in [*P13, *EDGES]:
        _, text = advice_for(con, typed(ds, unit))
        a = stored_advice(con)
        assert a["ec"] == float(ds), (ds, unit, a)
        if ds in P13:
            code, pct, minutes, litres = P13[ds]
            assert (a["code"], a["pct"], a["minutes"], a["litres_per_palm"] and int(a["litres_per_palm"])) == \
                   (code, pct, minutes, litres), (ds, unit, a)
            # ... and the farmer reads exactly those numbers
            if pct:
                assert f"{pct}% longer" in text and f"{minutes} minutes" in text and f"{litres} litres" in text, text
            else:
                assert "minutes" not in text, text
    edges = {}
    for ds in EDGES:
        advice_for(con, typed(ds, unit)); edges[ds] = stored_advice(con)["band"]
    assert edges == {"2.69": 0, "2.7": 1, "4.49": 1, "4.5": 2, "7.29": 2, "7.3": 3, "11.99": 3, "12": 4}


def test_b_same_advice_record_from_every_unit(con):
    # Same advice record whether the water was typed in dS/m, µS/cm or ppm, for every edge and P13 value.
    records = {}
    for k, unit in enumerate(("ds_m", "us_cm", "ppm")):
        phone = f"+97150000020{k}"
        join(con, unit, phone=phone)
        for ds in [*P13, *EDGES]:
            advice_for(con, typed(ds, unit), phone)
            a = stored_advice(con); a.pop("hot_day", None)
            records.setdefault(ds, []).append(a)
    for ds, rs in records.items():
        assert rs[0] == rs[1] == rs[2], (ds, rs)


# ---------- C: plausibility, UNITS, garbage, old users, regressions ----------
def test_c_zero_and_negative_are_refused(con):
    join(con, "us_cm")
    for t in ("0", "-5200", "0.0"):
        out = send(con, t)
        assert out[0]["body"] == "The reading must be more than 0. Please check the meter screen and send the number again."
    assert con.execute("SELECT count(*) FROM readings").fetchone()[0] == 0


def test_c_wrong_unit_is_flagged_and_fixed(con):
    join(con, "ds_m")
    out = send(con, "5200")[0]                         # µS/cm number, but dS/m picked when joining
    assert out["body"] == "5200 dS/m is very high for well water. Please check the unit on your meter screen and tap it:"
    assert [b[0] for b in out["buttons"]] == ["unit_ds_m", "unit_us_cm", "unit_ppm"]
    assert con.execute("SELECT count(*) FROM readings").fetchone()[0] == 0     # not accepted
    echo, text = advice_for_after_unit(con, "unit_us_cm")
    assert echo == "Got it: 5200 µS/cm = 5.2 dS/m. Is that right?"
    assert "10% longer" in text and "44 minutes" in text
    assert con.execute("SELECT meter_unit FROM farms").fetchone()[0] == "us_cm"      # the farm's unit is fixed too


def advice_for_after_unit(con, unit_id):
    echo = send(con, unit_id)[0]["body"]
    return echo, send(con, "r_yes")[0]["body"]


def test_c_real_edge_case_can_be_confirmed(con):
    # 25 dS/m is not refused: the farmer re-picks dS/m for it, sees the echo, and confirms.
    join(con, "ds_m")
    assert "very high" in send(con, "25")[0]["body"]
    assert send(con, "unit_ds_m")[0]["body"] == "Got it: 25 dS/m. Is that right?"
    assert "adviser" in send(con, "r_yes")[0]["body"].lower() or stored_advice(con)["code"] == "REFER"


def test_c_too_low_is_flagged(con):
    join(con, "us_cm")
    out = send(con, "5.2")[0]                          # dS/m number typed, µS/cm picked
    assert out["body"] == "5.2 µS/cm = 0.0052 dS/m is very low for well water. Please check the unit on your meter screen and tap it:"
    assert send(con, "unit_ds_m")[0]["body"] == "Got it: 5.2 dS/m. Is that right?"


def test_c_units_command_changes_the_unit(con):
    join(con, "ds_m")
    q = send(con, "UNITS")[0]
    assert q["body"].startswith("Which unit does your meter show?")
    assert [b[1] for b in q["buttons"]] == ["dS/m or mS/cm", "µS/cm", "ppm (TDS)"]
    assert send(con, "unit_ppm")[0]["body"] == "Saved: ppm (TDS). Send your meter number any time. To change it, send UNITS."
    assert con.execute("SELECT meter_unit FROM farms").fetchone()[0] == "ppm"
    assert advice_for(con, "2600")[0] == "Got it: 2600 ppm = 5.2 dS/m. Is that right?"
    send(con, "change units"); send(con, "µS/cm")                     # typed, not tapped
    assert con.execute("SELECT meter_unit FROM farms").fetchone()[0] == "us_cm"
    send(con, "UNITS")
    assert "CANCEL" in send(con, "what?")[0]["body"]                  # unclear: asked again, told how to leave
    assert "cmd_units" in dict(send(con, "help")[0]["rows"])                    # HELP still works in the middle


def test_c_garbage_still_handled(con):
    join(con, "us_cm")
    assert "didn't find a number" in send(con, "abc")[0]["body"]
    assert "too small or too big" in send(con, "1234567")[0]["body"]
    assert "too small or too big" in send(con, "99999999")[0]["body"]
    assert con.execute("SELECT count(*) FROM readings").fetchone()[0] == 0


def test_c_people_who_joined_before_units_are_asked_once(con):
    join(con, "ds_m")
    con.execute("UPDATE farms SET meter_unit=NULL"); con.commit()     # as on the live demo database today
    out = send(con, "5200")[0]
    assert out["body"].startswith("Before I read your number: which unit")
    assert send(con, "unit_us_cm")[0]["body"] == "Got it: 5200 µS/cm = 5.2 dS/m. Is that right?"
    send(con, "r_yes")
    assert send(con, "5200")[0]["body"] == "Got it: 5200 µS/cm = 5.2 dS/m. Is that right?"   # not asked again


def test_c_local_digits_and_hot_day_still_work(con):
    join(con, "us_cm", lang="ar")
    echo, text = advice_for(con, "٥٢٠٠")
    assert "5200 µS/cm = 5.2 dS/m" in echo
    con.execute("UPDATE weather SET tmax_c=42 WHERE date=?", ((TODAY + timedelta(days=2)).isoformat(),)); con.commit()
    _, hot = advice_for(con, "٥٢٠٠")
    from advisor.bot.flows import strings
    assert strings("ar")["hot_day"] in hot and strings("ar")["hot_day"] not in text
    con.execute("UPDATE weather SET tmax_c=41.9"); con.commit()
    _, cool = advice_for(con, "٥٢٠٠")
    assert strings("ar")["hot_day"] not in cool


# ---------- D: every language ----------
@pytest.mark.parametrize("lang,ask,saved,echo,high", [
    ("ar", "ما الوحدة التي يعرضها جهازك؟", "وحدة القياس: µS/cm", "وصلني: 5200 µS/cm = 5.2 dS/m. هل هذا صحيح؟",
     "الرقم 52000 µS/cm = 52 dS/m مرتفع جداً بالنسبة لماء البئر."),
    ("hi", "आपका मीटर कौन सी यूनिट दिखाता है?", "मीटर यूनिट: µS/cm", "मिल गया: 5200 µS/cm = 5.2 dS/m। क्या यह सही है?",
     "52000 µS/cm = 52 dS/m कुएँ के पानी के लिए बहुत ज़्यादा है।"),
    ("ur", "آپ کا میٹر کون سا یونٹ دکھاتا ہے؟", "میٹر یونٹ: µS/cm", "مل گیا: 5200 µS/cm = 5.2 dS/m۔ کیا یہ درست ہے؟",
     "52000 µS/cm = 52 dS/m کنویں کے پانی کے لیے بہت زیادہ ہے۔"),
])
def test_d_languages(con, lang, ask, saved, echo, high):
    send(con, "hi"); send(con, f"lang_{lang}"); send(con, "consent_yes")
    q = send(con, "LIWA1")[0]
    assert q["body"].startswith(ask) and all(len(b[1]) <= 20 for b in q["buttons"])
    send(con, "unit_us_cm")
    assert saved in send(con, "role_worker")[0]["body"]
    assert send(con, "5200")[0]["body"] == echo
    send(con, "r_no")
    assert send(con, "52000")[0]["body"].startswith(high)


def test_webhook_security_fails_closed(monkeypatch):
    from fastapi.testclient import TestClient

    from advisor.bot import app as appmod
    from advisor.bot import whatsapp
    assert not whatsapp.valid_signature(b"{}", "sha256=" + "0" * 64, "")       # empty secret never validates
    c = TestClient(appmod.app)
    monkeypatch.setenv("WA_VERIFY_TOKEN", "")
    assert c.get("/webhook?hub.mode=subscribe&hub.challenge=1").status_code == 403
    monkeypatch.setenv("WA_VERIFY_TOKEN", "t0ken")
    assert c.get("/webhook?hub.mode=subscribe&hub.verify_token=t0ken&hub.challenge=7").text == "7"
    assert c.get("/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=7").status_code == 403
    # the simulator refuses anything that came through a tunnel (public host name or forwarding headers)
    assert c.get("/sim", headers={"host": "abc.app.lhr.life"}).status_code == 403
    assert c.get("/sim", headers={"x-forwarded-proto": "https"}).status_code == 403
    assert c.get("/sim").status_code == 200
