"""Weekly crop water need (FAO-56) and the relative change between weeks.

ETc = Kc * ET0, Kc = 0.95 for mature date palms (FAO-56 Table 12).
We do not know each farm's absolute water use, so advice is a % change from
the farm's usual practice (BUILD_SPEC 4.4). Absolute minutes and litres come
only from the farm's own flow test (see field_tests.py).
"""
from __future__ import annotations

from collections.abc import Sequence

from advisor.constants import C


def etc_week(et0_daily: Sequence[float | None]) -> float | None:
    """Sum of Kc * ET0 over the days given. None if any day is missing."""
    if not et0_daily or any(v is None for v in et0_daily):
        return None
    return C()["date_palm_kc"]["use_for_mature_palms"] * float(sum(et0_daily))


def change_pct(this_week: float | None, last_week: float | None) -> float | None:
    """Relative change in ETc, %. None when either week is unknown."""
    if this_week is None or last_week is None or last_week <= 0:
        return None
    return (this_week - last_week) / last_week * 100


def round_pct(p: float) -> int:
    step = C()["design_parameters"]["leach_rounding_pct"]
    return int(round(p / step)) * step
