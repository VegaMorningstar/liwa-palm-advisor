"""The bot's two jobs: watering advice for everyone, satellite alerts for those who choose them."""
import pytest
from test_flows import con, join, say  # noqa: F401

from advisor import alerts

FIELDS = {"e0123": {"id": "e0123", "status": "flag", "pass": "2026-12-11", "flags": []},
          "p0002": {"id": "p0002", "status": "normal", "pass": "2026-12-11", "flags": []}}


@pytest.fixture(autouse=True)
def fields(monkeypatch):
    monkeypatch.setattr(alerts, "read_blocks", lambda *a: FIELDS)


def user(con, n=1):  # noqa: F811
    return con.execute("SELECT * FROM users WHERE user_id=?", (f"user_{n:03d}",)).fetchone()


def test_worker_gets_advice_only_and_can_switch_alerts_on(con):  # noqa: F811
    join(con)
    assert (user(con)["role"], user(con)["alerts"]) == ("worker", 0)
    [m] = say(con, "ALERTS")
    assert "dashboard/" in m["body"] and m["buttons"][0][0] == "alerts_on"     # no field linked yet: how to link one
    say(con, "alerts_on")
    assert user(con)["alerts"] == 1
    assert say(con, "alerts")[0]["buttons"][0][0] == "alerts_off"


def test_owner_from_the_map_gets_the_field_linked_and_then_alerted(con):  # noqa: F811
    assert say(con, "FIELD e0123")[0]["type"] == "list"       # not joined yet: normal sign-up, the field is remembered
    for m in ("lang_en", "consent_yes", "LIWA1", "method_drip", "40", "pools_no", "unit_ds_m"):
        say(con, m)
    assert [b[0] for b in say(con, "role_owner")[0]["buttons"]][:2] == ["animals_yes", "animals_no"]
    out = say(con, "animals_yes")
    assert con.execute("SELECT livestock FROM farms").fetchone()[0] == 1
    assert "joined" in out[0]["body"] and "e0123 is linked" in out[1]["body"]
    assert "e0123: weaker" in out[2]["body"] and "alerts are on" in out[2]["body"]
    assert [a.block_id for a in alerts.pending(con)] == ["e0123"]
    say(con, "6.2")                                            # the weak field changes the watering advice too
    assert "e0123" in say(con, "r_yes")[0]["body"]


def test_field_links_are_checked(con):  # noqa: F811
    join(con)
    assert "can't find" in say(con, "FIELD e9999")[0]["body"]
    assert "is linked" in say(con, "field P0002")[0]["body"]
    con.execute("INSERT INTO farms(farm_id, join_code, irrigation_method, usual_minutes) VALUES ('farm_02', 'LIWA2', 'drip', 40)")
    for m in ("hi", "lang_en", "consent_yes", "LIWA2", "unit_ds_m", "role_owner", "no"):
        say(con, m, "+971500000002")
    assert "another farm" in say(con, "FIELD p0002", "+971500000002")[0]["body"]


def test_a_farm_of_several_fields_is_linked_with_one_message(con):  # noqa: F811
    join(con)
    out = say(con, "FIELD e0123 p0002 e9999")
    assert "e0123 is linked" in out[0]["body"] and "p0002 is linked" in out[0]["body"] and "can't find field e9999" in out[0]["body"]
    assert "e0123: weaker" in out[1]["body"] and "p0002: looks normal" in out[1]["body"]
