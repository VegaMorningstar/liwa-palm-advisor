"""Water salt bands and leaching requirement (FAO Irrigation and Drainage Paper 29).

All numbers come from data/fao_constants.yaml:
  * band edges: FAO-29 Table 4, ECw column for date palm (2.7, 4.5, 7.3, 12 dS/m)
  * LR (surface)        = ECw / (5*ECe_target - ECw), ECe_target = 4.0 (FAO-29 Table 4)
  * LR (high-frequency) = ECw / (2*max_ECe),          max_ECe   = 32  (FAO-29 Table 4)
  * applied water factor = 1 / (1 - LR)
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


def leaching(ecw: float, method: str) -> Leaching:
    if method not in METHODS:
        raise ValueError(f"unknown irrigation method: {method}")
    k = C()["leaching"]
    d = C()["design_parameters"]
    if method in HIGH_FREQUENCY:
        lr = ecw / (2 * k["high_frequency"]["max_ece_ds_m"])
    else:
        ece = k["surface"]["ece_target_ds_m"]
        denom = 5 * ece - ecw
        # At ECw >= 5*ECe the formula breaks down (no amount of water reaches the
        # target). Those readings are band 4 and are referred, never leached.
        lr = ecw / denom if denom > 0 else 1.0
    raw = (1 / (1 - lr) - 1) * 100 if lr < 1 else float("inf")
    step, cap = d["leach_rounding_pct"], d["leach_extra_cap_pct"]
    rounded = max(step, int(round(raw / step)) * step) if raw != float("inf") else cap + step
    return Leaching(lr=lr, raw_pct=raw, pct=min(rounded, cap), capped=rounded > cap)
