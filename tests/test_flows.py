from datetime import date, timedelta

import pytest

from advisor import db
from advisor.bot.flows import Inbound, handle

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


def say(con, msg, phone="+971500000001"):
    m = Inbound(kind="button", id=msg) if msg.startswith(("lang_", "consent_", "method_", "pools_", "r_", "f_")) else Inbound(text=msg)
    return handle(con, phone, m, TODAY)


def join(con, lang="en", phone="+971500000001"):
    assert say(con, "hi", phone)[0]["type"] == "list"
    assert say(con, f"lang_{lang}", phone)[0]["type"] == "buttons"
    say(con, "consent_yes", phone)
    assert say(con, "LIWA1", phone)[0]["type"] == "list"
    say(con, "method_drip", phone)
    say(con, "40", phone)
    out = say(con, "pools_no", phone)
    return out[0]["body"]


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
    out = say(con, "62")
    assert "6.2" in out[0]["body"] and "62" in out[0]["body"]
    assert "again" in say(con, "r_no")[0]["body"]
    assert con.execute("SELECT COUNT(*) FROM readings").fetchone()[0] == 0


def test_bad_code_and_consent_declined(con):
    say(con, "hi", "+1"); say(con, "lang_en", "+1"); say(con, "consent_yes", "+1")
    assert "don't know" in say(con, "NOPE", "+1")[0]["body"]
    say(con, "hi", "+2"); say(con, "lang_en", "+2")
    assert "Nothing is saved" in say(con, "consent_no", "+2")[0]["body"]


def test_flow_test_gives_litres(con):
    join(con)
    say(con, "FLOW")
    assert "4 litres" in say(con, "150")[0]["body"]
    say(con, "4")
    say(con, "6.2")
    assert "704 litres" in say(con, "r_yes")[0]["body"]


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
    say(con, "method_flood"); say(con, "40"); say(con, "pools_yes")
    say(con, "6.2")
    assert "drainage" in say(con, "r_yes")[0]["body"]


def test_commands_and_stop(con):
    join(con)
    assert "FLOW" in say(con, "help")[0]["body"]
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
