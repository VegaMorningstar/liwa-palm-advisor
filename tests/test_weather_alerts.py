"""Weather warnings: the limits, the missing-data rule, who is told, and how often."""
from datetime import date, timedelta

import pytest
from test_alerts import con  # noqa: F401

from advisor import alerts
from advisor.bot.flows import LANGS, strings
from advisor.constants import C
from advisor.engine import hazards
from advisor.sources import locust

D0 = date(2026, 7, 10)


def day(i):
    return (D0 + timedelta(days=i)).isoformat()


def hours(n=4, tmax=40, tmin=28, rh_day=20, rh_night=40, rain=0.0, hot_day=None):
    out = []
    for i in range(n):
        for h in range(24):
            light = 8 <= h < 19
            v = {"t": (hot_day if hot_day and i == 1 and light else tmax if light else tmin), "rh": rh_day if light else rh_night, "rain": rain}
            out.append({"time": f"{day(i)}T{h:02d}:00", **{m: dict(v) for m in C()["hazards"]["models"]}})
    return out


def test_index_matches_the_published_table():
    # SDSU Extension Table 1 (°F, % -> index): 95/50 -> 85, 90/60 -> 83, 100/20 -> 82, rounded differently by a point at most
    for f, rh, want in ((95, 50, 85), (90, 60, 83), (100, 20, 82), (85, 85, 83)):
        assert abs(hazards.thi((f - 32) / 1.8, rh) - want) <= 1.0


def test_a_hot_day_with_a_cool_night_is_no_animal_warning():
    assert hazards.find(hours(tmax=44, rh_day=25, tmin=26), True, day(0)) == []


def test_heat_without_relief_at_night_warns_only_farms_with_animals():
    h = hours(tmax=44, rh_day=25, tmin=33, rh_night=60)
    [a] = hazards.find(h, True, day(0))
    assert (a.kind, a.day, round(a.value)) == ("animals", day(0), 45)
    assert hazards.find(h, False, day(0)) == []


def test_the_two_models_are_averaged_after_correction():
    # on average the two models read 0.2 too low, and another 1.1 in Liwa: 1.3 in all; the warning starts 0.3 before the line
    h = hours(tmax=44.3)
    assert hazards.find(h, False, day(0)) == []
    h = hours(tmax=44.5)
    [a] = hazards.find(h, False, day(0))
    assert a.kind == "heat" and a.value == 45.8
    for x in h:
        x["icon_global"]["t"] -= 2                           # one model alone is not enough
    assert hazards.find(h, False, day(0)) == []


def test_rain_the_lead_time_and_missing_hours():
    assert [(x.kind, x.value) for x in hazards.find(hours(rain=0.25), False, day(0))] == [("rain", 6.0)]
    late = hours()
    for x in late:
        if x["time"] >= day(3):
            x["icon_global"]["rain"] = x["ecmwf_ifs025"]["rain"] = 5
    assert hazards.find(late, False, day(0)) == []           # three days out: not yet
    gap = hours(tmax=49, rain=3)
    for x in gap:
        if x["time"].endswith("T14:00"):
            x["icon_global"] = {"t": None, "rh": None, "rain": None}
    assert hazards.find(gap, True, day(0)) == []             # never guessed


def test_one_message_per_heatwave_and_none_twice(con):  # noqa: F811
    h = hours(tmax=48, rh_day=20, tmin=33, rh_night=60)
    alerts.sync_weather(con, "farm_01", h, True, day(0))
    found = {a.kind: a for a in alerts.pending_weather(con, day(0))}
    assert set(found) == {"animals", "pest"}                 # the animal warning swallows the plain heat warning
    body = found["animals"].message()["body"]
    assert "49" in body and "10/7" in body
    for a in found.values():
        alerts.mark_weather_sent(con, a)
    later = [x | {"time": (date.fromisoformat(x["time"][:10]) + timedelta(days=3)).isoformat() + x["time"][10:]} for x in h]
    alerts.sync_weather(con, "farm_01", later, True, day(3))
    assert alerts.pending_weather(con, day(3)) == []
    con.execute("UPDATE users SET alerts=0")
    assert alerts.pending_weather(con, day(3)) == []


def test_palm_check_comes_back_every_two_months(con):  # noqa: F811
    def due(i):
        alerts.sync_weather(con, "farm_01", hours(), False, day(i))
        return [a for a in alerts.pending_weather(con, day(i)) if a.kind == "pest"]
    alerts.mark_weather_sent(con, due(0)[0])
    assert due(59) == [] and len(due(60)) == 1


def test_locust_level_is_read_not_assumed(con):  # noqa: F811
    page = "CENTRAL REGION: {} SITUATION. {} FORECAST. x EASTERN REGION: CALM Desert Locust Bulletin No. 578 ... Bahrain, UAE and Uganda"
    assert not locust.parse(page.format("CALM", "Isolated adults in Egypt.")).warn
    assert not locust.parse(page.format("CAUTION", "Groups in Sudan.")).warn
    assert locust.parse(page.format("CAUTION", "Groups seen in the UAE.")).warn
    assert locust.parse(page.format("THREAT", "Swarms in Saudi Arabia.")).warn
    with pytest.raises(ValueError):
        locust.parse("something else")
    alerts.sync_weather(con, "farm_01", hours(), False, day(0), locust=True)
    assert "locust" in {a.kind for a in alerts.pending_weather(con, day(0))}


@pytest.mark.parametrize("lang", LANGS)
def test_every_language_says_day_and_value_and_fits_a_button_message(lang):
    S = strings(lang)
    for k in ("w_animals", "w_heat", "w_rain", "w_pest", "w_locust"):
        body = S[k].format(day="10/7", v=48)
        assert len(body.encode("utf-16-le")) // 2 <= 1024
        assert k in ("w_pest", "w_locust") or ("10/7" in body and "48" in body)
    assert all("800555" in S[k] for k in ("pest_saved", "w_locust"))
