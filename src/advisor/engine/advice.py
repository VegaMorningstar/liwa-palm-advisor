"""Pick one action per farm per week (BUILD_SPEC 4.7, plus drainage from 4.5)."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date

from advisor.constants import C
from advisor.engine import salinity
from advisor.engine.field_tests import dose
from advisor.engine.water_need import change_pct, round_pct


@dataclass
class FarmWeek:
    today: date
    method: str
    last_reading_ec: float | None = None
    last_reading_date: date | None = None
    pools: bool = False                         # water stands long after irrigation
    etc_this: float | None = None
    etc_last: float | None = None
    tmax_week: float | None = None
    stressed_blocks: list[str] = field(default_factory=list)
    usual_minutes: float | None = None
    flow_lpm: float | None = None
    emitters_per_palm: int | None = None


@dataclass
class Advice:
    code: str
    pct: int = 0                 # + more / - less, vs usual practice
    band: int | None = None
    block: str | None = None
    minutes: int | None = None
    litres_per_palm: float | None = None
    hot_day: bool = False
    capped: bool = False
    ec: float | None = None      # the reading the advice is based on
    etc_this: float | None = None   # what the palms need this week and needed last week, mm (shown by "Why?")
    etc_last: float | None = None
    salt_pct: int = 0               # the part of pct that is for the salt; the rest is for a hotter week


def pick(w: FarmWeek) -> Advice:
    d = C()["design_parameters"]
    hot = w.tmax_week is not None and w.tmax_week >= d["hot_day_tmax_c"]
    a = _pick(w, d)
    a.hot_day = hot
    a.ec = w.last_reading_ec
    a.etc_this, a.etc_last = w.etc_this, w.etc_last
    if w.usual_minutes and a.code in {"STRESS_SALT", "LEACH", "HEAT_UP", "HEAT_DOWN", "STEADY"}:
        ds = dose(w.usual_minutes, a.pct, w.flow_lpm, w.emitters_per_palm)
        a.minutes, a.litres_per_palm = ds.minutes, ds.litres_per_palm
    return a


def _leach(code: str, lea, b: int, w: FarmWeek, d: dict, **more) -> Advice:
    """Extra water for the salt. If the week is also clearly hotter, the palms need both: water need / (1 - leaching share)
    (FAO 29), so the two increases multiply. The total never passes the cap. A cooler week does not cut the salt water."""
    ch = change_pct(w.etc_this, w.etc_last)
    pct, cap = lea.pct, d["leach_extra_cap_pct"]
    if ch is not None and ch >= d["heat_change_threshold_pct"]:
        pct = min(cap, round_pct(((1 + lea.pct / 100) * (1 + ch / 100) - 1) * 100))
    return Advice(code, pct=pct, band=b, capped=lea.capped or pct >= cap, salt_pct=lea.pct, **more)


def _pick(w: FarmWeek, d: dict) -> Advice:
    stale = (w.last_reading_date is None
             or (w.today - w.last_reading_date).days >= d["no_reading_days"])
    if stale or w.last_reading_ec is None:
        return Advice("ASK_READING")
    b = salinity.band(w.last_reading_ec)
    if b >= 4:
        return Advice("REFER", band=b)
    lea = salinity.leaching(w.last_reading_ec, w.method)
    if w.stressed_blocks and b >= 2:
        # Extra water for salt only helps if it drains: otherwise check drainage.
        if w.pools:
            return Advice("DRAIN", band=b, block=w.stressed_blocks[0])
        return _leach("STRESS_SALT", lea, b, w, d, block=w.stressed_blocks[0])
    if w.stressed_blocks:
        return Advice("STRESS_CHECK", band=b, block=w.stressed_blocks[0])
    if b >= 1:
        if w.pools:
            return Advice("DRAIN", band=b)
        return _leach("LEACH", lea, b, w, d)
    ch = change_pct(w.etc_this, w.etc_last)
    cap = d["leach_extra_cap_pct"]
    if ch is not None and ch >= d["heat_change_threshold_pct"]:
        return Advice("HEAT_UP", pct=min(cap, round_pct(ch)), band=b)
    if ch is not None and ch <= -d["heat_change_threshold_pct"]:
        return Advice("HEAT_DOWN", pct=-min(cap, round_pct(-ch)), band=b)
    return Advice("STEADY", band=b)
