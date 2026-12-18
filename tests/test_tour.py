"""Trying the bot without a farm, the reasons behind advice, the farm's own history, and a walk through every button.

The last test is the important one: in every language it taps whatever the bot offers, hundreds of times, and checks that no
tap is ever met with silence, an error, an unfinished text or a message WhatsApp would refuse.
"""
import random
import re
from datetime import UTC, datetime, timedelta

import pytest
from test_flows import TODAY, con  # noqa: F401

from advisor import alerts
from advisor.bot import voice, whatsapp
from advisor.bot.flows import LANGS, Inbound, handle, strings, trend_of
from advisor.engine import advice as adv
from advisor.jobs import weekly

ME, YOU = "+971500000011", "+971500000012"


@pytest.fixture
def demo(con, monkeypatch, tmp_path):  # noqa: F811
    p = tmp_path / "v.ogg"
    p.write_bytes(b"x")
    monkeypatch.setattr(voice, "speak", lambda *a: p)
    monkeypatch.setattr(alerts, "read_blocks", lambda *a: {"f0001": {"id": "f0001", "status": "unknown", "flags": []}})
    con.execute("INSERT INTO farms(farm_id, join_code, irrigation_method, usual_minutes, pools, flow_lpm, emitters_per_palm) VALUES ('farm_demo','DEMO1','drip',40,0,0.1333,4)")
    for i in range(14):
        con.execute("INSERT INTO weather VALUES ('farm_demo', ?, ?, 30, 5)", ((TODAY - timedelta(days=7 - i)).isoformat(), 5.0))
    return con


def tap(c, i, who=ME):
    return handle(c, who, Inbound("button", "", i), TODAY)


def type_(c, t, who=ME):
    return handle(c, who, Inbound("text", t), TODAY)


def ids(m):
    return [b[0].split(":")[0] for b in m.get("buttons", [])]


def start(c, who=ME, lang="en", role="role_owner"):
    type_(c, "hi", who)
    tap(c, f"lang_{lang}", who)
    assert ids(tap(c, "consent_yes", who)[0]) == ["try_demo"]
    assert ids(tap(c, "try_demo", who)[0])[:2] == ["role_worker", "role_owner"]       # no meter question for somebody just looking
    out = tap(c, role, who)
    return tap(c, "animals_yes", who) if role == "role_owner" else out


def test_the_whole_tour_by_tapping_only(demo):
    out = start(demo)
    assert "demo2: weaker" in out[-2]["body"] and ids(out[-1]) == ["demo_read", "demo_alert", "cmd_help"]
    assert "5.2 dS/m" in tap(demo, "demo_read")[-1]["body"]
    out = tap(demo, "r_yes")
    assert "🟠 Salt in your water" in out[1]["body"] and ids(out[1]) == ["listen", "cmd_why", "cmd_help"]
    assert ids(out[2]) == ["demo_alert", "cmd_farm", "cmd_alerts"]                     # what to look at next
    why = tap(demo, "cmd_why")[0]["body"]
    assert "hotter week" not in out[1]["body"]                                           # flat weather in this test
    assert "10–25%" in why and "FAO" in why and "mm of water" in why
    shown = tap(demo, "demo_alert")
    assert "Satellite picture" in shown[2]["body"] and "Dangerous heat" in shown[3]["body"] and "cmd_help" in ids(shown[3])
    assert "4.6 → 4.8 → 5.0 → 5.1 → 5.2" in tap(demo, "cmd_farm")[0]["body"]
    assert "saltier" in tap(demo, "cmd_farm")[0]["body"]
    tap(demo, "demo_read")
    assert len(tap(demo, "r_yes")) == 2                                                # the tour message comes once


def test_two_people_trying_it_never_touch_each_other(demo):
    start(demo, ME)
    start(demo, YOU, role="role_worker")
    tap(demo, "cmd_units", ME)
    tap(demo, "unit_ppm", ME)
    type_(demo, "8000", ME)
    tap(demo, "r_yes", ME)
    assert "dS/m or mS/cm" in tap(demo, "cmd_farm", YOU)[0]["body"] and "16 dS/m" not in tap(demo, "cmd_farm", YOU)[0]["body"]
    type_(demo, "STOP", ME)
    assert [r[0] for r in demo.execute("SELECT farm_id FROM farms WHERE demo_of IS NOT NULL")] == ["demo_user_002"]
    assert demo.execute("SELECT COUNT(*) FROM readings WHERE farm_id='demo_user_001'").fetchone()[0] == 0


@pytest.mark.parametrize("word", ["hi", "Help!", "thanks", "नमस्ते", "مرحبا"])
def test_a_greeting_during_sign_up_is_not_a_wrong_answer(demo, word):
    type_(demo, "hi")
    tap(demo, "lang_en")
    tap(demo, "consent_yes")
    [m] = type_(demo, word)
    assert m["body"].startswith("Please send the join code") and ids(m) == ["try_demo"]
    assert "don't know that code" in type_(demo, "XYZ9")[0]["body"]


def test_last_weeks_advice_is_asked_about_and_the_answer_goes_to_that_advice(con):  # noqa: F811
    from test_flows import join, say
    join(con)
    say(con, "6.2")
    assert len(say(con, "r_yes")) == 1                          # nothing to ask yet
    con.execute("UPDATE advice SET sent_at=?", ((datetime.now(UTC) - timedelta(days=7)).isoformat(timespec="seconds"),))
    say(con, "6.4")
    assert ids(say(con, "r_yes")[1]) == ["f_yes", "f_no", "f_prob"]
    say(con, "f_yes")
    assert [r[0] for r in con.execute("SELECT followed FROM advice ORDER BY id")] == ["yes", None]


def test_a_salty_and_hotter_week_gets_water_for_both():
    w = adv.FarmWeek(today=TODAY, method="drip", last_reading_ec=5.2, last_reading_date=TODAY, usual_minutes=40, etc_this=36, etc_last=30)
    a = adv.pick(w)
    assert (a.code, a.salt_pct, a.pct) == ("LEACH", 10, 30)      # 1.10 x 1.20 = 1.32, held at the 30 % cap
    w.etc_this = 30
    assert adv.pick(w).pct == 10
    w.etc_this = 20                                              # a cooler week never cuts the water that carries the salt away
    assert adv.pick(w).pct == 10


def test_trend_needs_three_readings_and_ignores_one_odd_value():
    assert trend_of([5, 9]) is None
    assert trend_of([4.6, 4.8, 5.0, 5.1, 5.2]) == "up"
    assert trend_of([5.0, 5.1, 9.0, 5.0, 5.1]) == "flat"
    assert trend_of([7, 6.5, 6, 5.5]) == "down"


def test_weekly_reminder_once_a_week_and_never_to_a_demo(demo):
    from test_flows import join
    join(demo)
    start(demo)
    assert weekly.pending(demo) == []                            # joined today
    demo.execute("UPDATE users SET consent_at=?", ((datetime.now(UTC) - timedelta(days=8)).isoformat(timespec="seconds"),))
    assert [p["user_id"] for p in weekly.pending(demo)] == ["user_001"]
    weekly.mark_sent(demo, "user_001")
    assert weekly.pending(demo) == []


def test_whatsapp_resending_a_message_gets_one_answer(monkeypatch):
    import advisor.bot.app as app
    sent = []
    monkeypatch.setattr(app, "_handle", lambda s, m: [{"type": "text", "body": "x"}])
    monkeypatch.setattr(app.whatsapp, "send", lambda to, m: sent.append(m))
    monkeypatch.setattr(app.whatsapp, "seen", lambda mid: None)
    app._done.clear()
    app._answer([("1", Inbound("text", "5", mid="wamid.1")), ("1", Inbound("text", "5", mid="wamid.1"))])
    assert len(sent) == 1


WORDS = ["hi", "5.2", "62", "0", "abc", "yes", "no", "thanks", "cancel", "help", "FIELD f9999", "FIELD f0001", "30 32 29 55", "1 600", "8", "🙏", "999999999"]


@pytest.mark.parametrize("lang", LANGS)
def test_tap_everything(demo, lang):
    rng, S = random.Random(lang), strings(lang)
    units = lambda t: len(t.encode("utf-16-le")) // 2  # noqa: E731
    out, reached = start(demo, lang=lang), {"demo_read", "r_yes", "demo_alert"}
    assert tap(demo, "demo_alert") and tap(demo, "demo_read")
    out = tap(demo, "r_yes")
    for _ in range(250):
        offers = [b for m in out for b in (m.get("buttons") or m.get("rows") or [])]
        fresh = bool(offers) and rng.random() < 0.75
        if fresh:
            new = [b for b in offers if b[0].split(":")[0] not in reached]
            i = rng.choice(new if new and rng.random() < 0.7 else offers)[0]
            reached.add(i.split(":")[0])
            out = tap(demo, i)
        else:
            kind = rng.choice(["text"] * 8 + ["photo", "voice", "other"])
            out = handle(demo, ME, Inbound(kind, rng.choice(WORDS) if kind == "text" else "", "m1" if kind != "text" else ""), TODAY)
        assert out, "silence"
        for m in out:
            assert m["body"].strip() and not re.search(r"\{\w+\}", m["body"]), m["body"]
            assert not (fresh and m["body"] == S["old_button"]), i
            whatsapp.to_payload("1", m, "id")
            if m["type"] == "buttons":
                assert 1 <= len(m["buttons"]) <= 3 and units(m["body"]) <= 1024, m["body"]
                assert len({b[0] for b in m["buttons"]}) == len(m["buttons"])
                for _, t in m["buttons"]:
                    assert units(t) <= 20, (lang, t)
            if m["type"] == "list":
                assert len(m["rows"]) <= 10 and all(units(t) <= 24 for _, t in m["rows"])
    assert {"demo_read", "demo_alert", "cmd_why", "cmd_farm", "cmd_alerts", "r_yes", "listen"} <= reached


def test_reading_history_keeps_its_order_in_arabic():
    assert whatsapp.ltr("قراءاتك:\n4.6 → 4.8 → 5.2") == "قراءاتك:\n\u200e4.6 → 4.8 → 5.2\u200e"
    assert whatsapp.ltr("يخسر 10–25% من") == "يخسر \u200e10–25%\u200e من"
