"""Palm stress from Sentinel-2 SAVI (BUILD_SPEC 4.6). Shows palm stress, never soil salt.

z = (savi - median) / (1.4826 * MAD), against the same +-15-day window in the
previous 3 years. Flag after 2 consecutive obs with z <= -1.5; clear after 2
consecutive obs above -1.0. All thresholds are tunable design parameters.
"""
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from statistics import median


def savi(nir: float, red: float) -> float:
    """SAVI with L = 0.5; inputs are reflectance 0..1 (S2 SR: divide by 10000)."""
    return 1.5 * (nir - red) / (nir + red + 0.5)


def baseline(values: Sequence[float]) -> tuple[float, float]:
    med = median(values)
    mad = median(abs(v - med) for v in values)
    return med, mad


def z_score(value: float, med: float, mad: float, scale: float = 1.4826, floor: float = 0.0) -> float | None:
    """(value - median) / spread, where spread = max(1.4826 * MAD, floor).

    `floor` is a minimum spread (in the index's own units). Without it, a block whose earlier years were almost
    identical has a MAD near zero and a small change gives an absurd z (we saw -47). The default 0 keeps the
    original behaviour; the dashboard passes a floor set from typical Sentinel-2 index noise (a tunable design parameter)."""
    spread = max(scale * mad, floor)
    if spread <= 0:
        return None
    return (value - med) / spread


@dataclass
class StressState:
    flagged: bool = False
    reason: list[tuple[str, float]] = field(default_factory=list)   # (date, z)


def run_flags(obs: Sequence[tuple[str, float | None]], z_flag=-1.5, z_clear=-1.0, n=2) -> StressState:
    """obs: time-ordered (date, z). Returns the state after the last observation."""
    st = StressState()
    low: list[tuple[str, float]] = []
    high = 0
    for date, z in obs:
        if z is None:
            continue
        if not st.flagged:
            low = low + [(date, z)] if z <= z_flag else []
            if len(low) >= n:
                st.flagged, st.reason, high = True, list(low), 0
        else:
            high = high + 1 if z > z_clear else 0
            if z <= z_flag:
                st.reason.append((date, z))
            if high >= n:
                st.flagged, st.reason, low = False, [], []
    return st
