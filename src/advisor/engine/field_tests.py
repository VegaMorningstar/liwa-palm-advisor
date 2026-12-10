"""Field tests a worker can do with a bucket and a phone timer.

Flow test: time how long one emitter (or bubbler) takes to fill a known volume.
  flow (L/min) = litres / (seconds / 60)
Uniformity: time several emitters on one valve; distribution uniformity of the
low quarter, DU_lq = mean(lowest 25% of flows) / mean(all flows)
(Merriam & Keller 1978). Rating bands are design parameters (see constants).

Minutes and litres are built only from the farm's own numbers:
  new minutes  = usual minutes * (1 + change%)
  litres/palm  = emitter flow * emitters per palm * minutes
Nothing here estimates how much water a palm "needs" in litres.
"""
from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

from advisor.constants import C


def flow_l_per_min(litres: float, seconds: float) -> float:
    if litres <= 0 or seconds <= 0:
        raise ValueError("litres and seconds must be positive")
    return litres / (seconds / 60)


@dataclass(frozen=True)
class Uniformity:
    du: float                 # 0..1
    rating: str               # good | fair | poor
    mean_flow: float          # L/min
    low_idx: list[int]        # emitters in the low quarter (0-based), to check first


def uniformity(flows: Sequence[float]) -> Uniformity:
    t = C()["field_tests"]
    if len(flows) < t["min_emitters"]:
        raise ValueError(f"time at least {t['min_emitters']} emitters")
    if any(f <= 0 for f in flows):
        raise ValueError("every flow must be positive")
    n_low = max(1, math.floor(len(flows) / 4))
    order = sorted(range(len(flows)), key=lambda i: flows[i])
    low = order[:n_low]
    mean_all = sum(flows) / len(flows)
    du = (sum(flows[i] for i in low) / n_low) / mean_all
    rating = "good" if du >= t["uniformity_good"] else "fair" if du >= t["uniformity_poor"] else "poor"
    return Uniformity(du=du, rating=rating, mean_flow=mean_all, low_idx=sorted(low))


@dataclass(frozen=True)
class Dose:
    minutes: int
    litres_per_palm: float | None


def dose(usual_minutes: float, change_pct: float, flow_lpm: float | None = None,
         emitters_per_palm: int | None = None) -> Dose:
    """Minutes per valve run after a % change, and litres per palm if the flow test is known."""
    if usual_minutes <= 0:
        raise ValueError("usual minutes must be positive")
    minutes = max(1, int(round(usual_minutes * (1 + change_pct / 100))))
    litres = None
    if flow_lpm and emitters_per_palm:
        litres = round(flow_lpm * emitters_per_palm * minutes, 0)
    return Dose(minutes=minutes, litres_per_palm=litres)
