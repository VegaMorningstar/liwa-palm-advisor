"""Water salt bands and leaching requirement (FAO Irrigation and Drainage Paper 29).

All numbers come from data/fao_constants.yaml:
  * band edges: FAO-29 Table 4, ECw column for date palm (2.7, 4.5, 7.3, 12 dS/m)
  * LR (surface)        = ECw / (5*ECe_target - ECw), ECe_target = 4.0 (FAO-29 Table 4)
      FAO-29 Rev.1 (1985) equation (9); read from the equation image on fao.org/4/t0234e/T0234E03.htm,
      including FAO's own worked example (ECw 3.6, ECe 2.5 -> LR 0.40), which tests/test_engine.py repeats.
  * LR (high-frequency) = ECw / (2*max_ECe),          max_ECe   = 32  (FAO-29 Table 4)
      Not in Rev.1: it is in the original FAO-29 (Ayers & Westcot 1976), section "For high frequency
      sprinkler or drip irrigation (near daily)", step 2c, "The factor 2 is obtained from (ECsw = 2ECe)".
  * applied water factor = 1 / (1 - LR): FAO-29 Rev.1 equation (7), AW = ET / (1 - LR)
  * +30% cap and 5% rounding are design parameters (BUILD_SPEC 4.5), not literature.
The meter reads mS/cm; 1 mS/cm = 1 dS/m.
"""
from __future__ import annotations

from dataclasses import dataclass

from advisor.constants import C

HIGH_FREQUENCY = {"drip", "bubbler"}
METHODS = {"drip", "bubbler", "basin", "flood"}


def band(ecw: float) -> int:
    """0 = no expected yield loss ... 4 = above safe limits (FAO-29 Table 4)."""
    return sum(ecw >= e for e in C()["water_bands"]["edges_ecw_ds_m"])


@dataclass(frozen=True)
class Leaching:
    lr: float          # leaching requirement, fraction
    raw_pct: float     # extra water over crop need, %, unrounded
    pct: int           # rounded to 5% and capped
    capped: bool


def lr_surface(ecw: float, ece: float) -> float:
    """FAO-29 Rev.1 equation (9): LR = ECw / (5 ECe - ECw). 1.0 when no amount of water can reach ECe."""
    denom = 5 * ece - ecw
    return ecw / denom if denom > 0 else 1.0


def lr_high_frequency(ecw: float, max_ece: float) -> float:
    """FAO-29 (1976) drip / near-daily sprinkler: LR = ECw / (2 max ECe)."""
    return ecw / (2 * max_ece)


def applied_water_factor(lr: float) -> float:
    """FAO-29 Rev.1 equation (7): AW = ET / (1 - LR), so the factor on crop need is 1 / (1 - LR)."""
    return 1 / (1 - lr) if lr < 1 else float("inf")


def leaching(ecw: float, method: str) -> Leaching:
    if method not in METHODS:
        raise ValueError(f"unknown irrigation method: {method}")
    k = C()["leaching"]
    d = C()["design_parameters"]
    if method in HIGH_FREQUENCY:
        lr = lr_high_frequency(ecw, k["high_frequency"]["max_ece_ds_m"])
    else:
        # At ECw >= 5*ECe the formula breaks down (no amount of water reaches the
        # target). Those readings are band 4 and are referred, never leached.
        lr = lr_surface(ecw, k["surface"]["ece_target_ds_m"])
    raw = (applied_water_factor(lr) - 1) * 100
    step, cap = d["leach_rounding_pct"], d["leach_extra_cap_pct"]
    rounded = max(step, int(round(raw / step)) * step) if raw != float("inf") else cap + step
    return Leaching(lr=lr, raw_pct=raw, pct=min(rounded, cap), capped=rounded > cap)
