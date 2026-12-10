"""Blending two wells to reach a target water salt level.

Approximation: the EC of a mix is close to the flow-weighted mean of the two
ECs (linear mixing). This is how dilution is usually estimated in the field; it
is approximate because EC is not perfectly additive at high salt levels. The
page states this limit, and the worker should test the mixed water.
  f (share of the fresher well) = (EC_salty - target) / (EC_salty - EC_fresh)
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Blend:
    fresh_share: float | None   # 0..1 share of the fresher well; None if impossible
    mix_ec: float | None
    note: str                   # "ok" | "fresh_too_salty" | "already_below" | "same"


def blend(ec_a: float, ec_b: float, target: float) -> Blend:
    if min(ec_a, ec_b, target) <= 0:
        raise ValueError("EC values must be positive")
    fresh, salty = sorted((ec_a, ec_b))
    if abs(salty - fresh) < 1e-9:
        return Blend(None, fresh, "same")
    if salty <= target:
        return Blend(0.0, salty, "already_below")
    if fresh > target:
        return Blend(1.0, fresh, "fresh_too_salty")
    f = (salty - target) / (salty - fresh)
    return Blend(f, f * fresh + (1 - f) * salty, "ok")
