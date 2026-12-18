from datetime import UTC, datetime, timedelta

import pytest

from advisor import alerts, db
from advisor.bot import whatsapp
from advisor.bot.flows import LANGS, strings


def block(status, day="2026-12-11"):
    return {"p0002": {"id": "p0002", "status": status, "pass": day, "flags": []}}


@pytest.fixture
def con(tmp_path, monkeypatch):
    monkeypatch.setenv("PHONE_SALT", "test-salt")
    c = db.connect(tmp_path / "t.db")
    c.execute("INSERT INTO farms(farm_id, join_code) VALUES ('farm_01', 'LIWA1')")
    u = db.user_for(c, "+971500000001")
    c.execute("UPDATE users SET farm_id='farm_01', language='ar', alerts=1, consent_at=?, last_in_at=? WHERE user_id=?",
              (db.now(), db.now(), u["user_id"]))
    alerts.link(c, "farm_01", ["p0002"], block("normal"))
    return c


def test_a_new_flag_is_told_once(con):
    alerts.sync(con, block("normal"))
    assert alerts.pending(con) == []
    alerts.sync(con, block("flag"))
    [a] = alerts.pending(con)
    assert (a.block_id, a.lang, a.in_window) == ("p0002", "ar", True)
    assert "p0002" in a.message()["body"]
    alerts.mark_sent(con, a)
    alerts.sync(con, block("flag", "2026-12-16"))
    assert alerts.pending(con) == []


def test_weak_again_after_recovery_is_a_new_alert(con):
    alerts.sync(con, block("flag"))
    alerts.mark_sent(con, alerts.pending(con)[0])
    alerts.sync(con, block("unknown", "2026-12-16"))      # cloudy: nothing changes
    assert alerts.pending(con) == []
    alerts.sync(con, block("normal", "2026-12-21"))
    alerts.sync(con, block("flag", "2026-12-26"))
    assert len(alerts.pending(con)) == 1


def test_recovery_is_told_once_and_only_after_an_alert(con):
    alerts.sync(con, block("flag"))
    alerts.mark_sent(con, alerts.pending(con)[0])
    alerts.sync(con, block("normal", "2026-12-21"))
    [a] = alerts.pending(con)
    assert a.recovered and a.message()["body"] == strings("ar")["recovered"].format(block="p0002")
    alerts.mark_sent(con, a)
    assert alerts.pending(con) == []


def test_only_people_who_want_alerts_get_them(con):
    con.execute("UPDATE users SET alerts=0")
    alerts.sync(con, block("flag"))
    assert alerts.pending(con) == []


def test_outside_the_24_hour_window(con):
    alerts.sync(con, block("flag"))
    assert not alerts.pending(con, datetime.now(UTC) + timedelta(hours=25))[0].in_window


def test_stopped_users_get_nothing(con):
    alerts.sync(con, block("flag"))
    db.forget(con, "user_001")
    assert alerts.pending(con) == []


def test_unknown_block_is_refused(con):
    with pytest.raises(ValueError):
        alerts.link(con, "farm_01", ["p9999"], block("normal"))


def test_every_language_has_the_alert_and_the_template_payload_is_right():
    for lang in LANGS:
        assert "{block}" in strings(lang)["alert"]
    p = whatsapp.template_payload("971500000001", "palm_alert", "en", ["p0002"])
    assert p["template"]["components"][0]["parameters"] == [{"type": "text", "text": "p0002"}]
