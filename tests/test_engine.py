from datetime import date, timedelta

import pytest

from advisor.bot import parse
from advisor.engine import advice, blending, field_tests, salinity, stress, water_need

TODAY = date(2026, 12, 11)


# ---------- salinity: FAO-29 bands and leaching ----------
@pytest.mark.parametrize("ec,b", [(0.5, 0), (2.69, 0), (2.7, 1), (4.5, 2), (7.29, 2), (7.3, 3), (11.9, 3), (12, 4), (20, 4)])
def test_bands(ec, b):
    assert salinity.band(ec) == b


def test_leaching_drip_formula():
    # LR = 6.2 / (2*32) = 0.0969; 1/(1-LR)-1 = 10.7% -> 10%
    lea = salinity.leaching(6.2, "drip")
    assert lea.lr == pytest.approx(6.2 / 64)
    assert lea.pct == 10 and not lea.capped


def test_leaching_surface_formula_and_cap():
    # LR = 6.2 / (20 - 6.2) = 0.449 -> +81.6% -> capped at 30
    lea = salinity.leaching(6.2, "flood")
    assert lea.lr == pytest.approx(6.2 / 13.8)
    assert lea.pct == 30 and lea.capped


def test_lr_matches_fao29_worked_examples():
    # FAO-29 Rev.1 equation (9), FAO's own worked example under the equation: ECe 2.5,
    # canal water ECw 0.23 -> LR 0.02, well water ECw 3.6 -> LR 0.40 (printed to 2 decimals).
    assert round(salinity.lr_surface(0.23, 2.5), 2) == 0.02
    assert round(salinity.lr_surface(3.6, 2.5), 2) == 0.40
    # FAO-29 (1976) high-frequency form: LR = ECw / (2 max ECe); date palm max ECe 32 (Table 4)
    assert salinity.lr_high_frequency(6.4, 32) == pytest.approx(0.1)
    # FAO-29 Rev.1 equation (7): AW = ET / (1 - LR)
    assert salinity.applied_water_factor(0.2) == pytest.approx(1.25)


def test_bot_example_5_2_drip_end_to_end():
    # The worked example shown to the owner: 5.2 on drip, usual 40 min, 4 drippers at 8 L/h.
    lea = salinity.leaching(5.2, "drip")
    assert lea.lr == pytest.approx(5.2 / 64)                  # 0.08125
    assert lea.raw_pct == pytest.approx(8.84, abs=0.01)       # 1/(1-0.08125) - 1
    assert lea.pct == 10                                       # rounded to the 5% step
    d = field_tests.dose(40, lea.pct, 8 / 60, 4)
    assert d.minutes == 44 and d.litres_per_palm == 23         # 0.1333 * 4 * 44 = 23.5 -> 23


def test_leaching_minimum_step():
    assert salinity.leaching(0.5, "drip").pct == 5


def test_leaching_unknown_method():
    with pytest.raises(ValueError):
        salinity.leaching(3, "sprinkler")


# ---------- water need (FAO-56) ----------
def test_etc_and_change():
    this = water_need.etc_week([8] * 7)
    last = water_need.etc_week([6.5] * 7)
    assert this == pytest.approx(0.95 * 56)
    assert water_need.change_pct(this, last) == pytest.approx((56 - 45.5) / 45.5 * 100)


def test_etc_missing_day():
    assert water_need.etc_week([5, None, 5]) is None
    assert water_need.change_pct(None, 10) is None


# ---------- field tests ----------
def test_flow():
    assert field_tests.flow_l_per_min(10, 150) == pytest.approx(4.0)


def test_uniformity_good_and_poor():
    good = field_tests.uniformity([4.0, 4.1, 3.9, 4.0, 4.05, 3.95, 4.0, 4.0])
    assert good.rating == "good" and good.du > 0.95
    poor = field_tests.uniformity([4.0, 4.0, 1.0, 4.0, 1.2, 4.0, 4.0, 4.0])
    assert poor.rating == "poor" and poor.low_idx == [2, 4]


def test_uniformity_needs_four():
    with pytest.raises(ValueError):
        field_tests.uniformity([4, 4, 4])


def test_dose_minutes_and_litres():
    d = field_tests.dose(40, 10, flow_lpm=4.0, emitters_per_palm=4)
    assert d.minutes == 44 and d.litres_per_palm == 704
    assert field_tests.dose(40, -15).minutes == 34
    assert field_tests.dose(40, 0).litres_per_palm is None


# ---------- blending ----------
def test_blend_ok():
    b = blending.blend(2.0, 8.0, 4.0)
    assert b.note == "ok" and b.fresh_share == pytest.approx(4 / 6) and b.mix_ec == pytest.approx(4.0)


def test_blend_edges():
    assert blending.blend(5.0, 8.0, 4.0).note == "fresh_too_salty"
    assert blending.blend(1.0, 2.0, 4.0).note == "already_below"


# ---------- stress ----------
def test_savi():
    assert stress.savi(0.3, 0.1) == pytest.approx(1.5 * 0.2 / 0.9)


def test_stress_flag_and_clear():
    st = stress.run_flags([("d1", -1.6), ("d2", -0.5), ("d3", -1.7), ("d4", -2.0)])
    assert st.flagged and [d for d, _ in st.reason] == ["d3", "d4"]
    st = stress.run_flags([("d1", -1.6), ("d2", -1.8), ("d3", -0.8), ("d4", -0.2)])
    assert not st.flagged


def test_z_zero_mad():
    assert stress.z_score(0.3, 0.3, 0) is None


def test_z_floor_stops_huge_scores():
    # earlier years almost identical (MAD 0.002): a 0.14 drop used to read as z = -47
    assert stress.z_score(0.17, 0.31, 0.002) < -40
    assert stress.z_score(0.17, 0.31, 0.002, floor=0.03) == pytest.approx(-0.14 / 0.03)
    # a floor never makes a zero-spread block scoreable by itself being zero
    assert stress.z_score(0.3, 0.3, 0, floor=0.0) is None


# ---------- advice: one test per row of BUILD_SPEC 4.7 ----------
def week(**kw):
    base = dict(today=TODAY, method="drip", last_reading_ec=1.5, last_reading_date=TODAY - timedelta(days=1),
                etc_this=40.0, etc_last=40.0, tmax_week=35.0)
    base.update(kw)
    return advice.FarmWeek(**base)


def test_ask_reading():
    assert advice.pick(week(last_reading_date=TODAY - timedelta(days=10))).code == "ASK_READING"
    assert advice.pick(week(last_reading_ec=None, last_reading_date=None)).code == "ASK_READING"


def test_refer():
    assert advice.pick(week(last_reading_ec=13)).code == "REFER"


def test_stress_salt():
    a = advice.pick(week(last_reading_ec=6.2, stressed_blocks=["block_01a"]))
    assert a.code == "STRESS_SALT" and a.block == "block_01a" and a.pct == 10


def test_stress_check():
    assert advice.pick(week(last_reading_ec=3.0, stressed_blocks=["block_01b"])).code == "STRESS_CHECK"


def test_leach():
    a = advice.pick(week(last_reading_ec=6.2, usual_minutes=40, flow_lpm=4.0, emitters_per_palm=4))
    assert (a.code, a.pct, a.minutes, a.litres_per_palm) == ("LEACH", 10, 44, 704)


def test_drain_instead_of_leach():
    assert advice.pick(week(last_reading_ec=6.2, pools=True)).code == "DRAIN"
    assert advice.pick(week(last_reading_ec=6.2, pools=True, stressed_blocks=["b"])).code == "DRAIN"


def test_heat_up_and_down():
    up = advice.pick(week(etc_this=48.0, etc_last=40.0, usual_minutes=40))
    assert (up.code, up.pct, up.minutes) == ("HEAT_UP", 20, 48)
    down = advice.pick(week(etc_this=32.0, etc_last=40.0, usual_minutes=40))
    assert (down.code, down.pct, down.minutes) == ("HEAT_DOWN", -20, 32)


def test_steady_and_missing_weather():
    assert advice.pick(week()).code == "STEADY"
    assert advice.pick(week(etc_this=None)).code == "STEADY"


def test_hot_day_line():
    assert advice.pick(week(tmax_week=43)).hot_day
    assert not advice.pick(week(tmax_week=41)).hot_day


# ---------- parsing ----------
@pytest.mark.parametrize("text,v", [("6.2", 6.2), ("6,2", 6.2), ("٦٫٢", 6.2), ("۶٫۲", 6.2), ("६.२", 6.2),
                                    ("reading is 4.8 today", 4.8), ("EC: 3", 3.0)])
def test_parse_ok(text, v):
    r = parse.reading(text)
    assert r.status == "ok" and r.value == pytest.approx(v)


def test_parse_typo_and_range():
    r = parse.reading("62")
    assert r.status == "maybe_decimal" and r.suggestion == pytest.approx(6.2)
    assert parse.reading("hello").status == "none"
    assert parse.reading("0.01").status == "out_of_range"
    assert parse.reading("500").status == "out_of_range"
