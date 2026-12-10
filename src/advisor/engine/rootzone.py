"""Root-zone salt over the long term (FAO-29 Rev.1), for the root-zone explorer.

* Average root-zone soil salt: ECe = ECw * X, X from FAO-29 Table 3 (equation 8).
* Salt by depth: FAO-29 Example 2 method. With leaching fraction LF, the water
  entering the soil is ET/(1-LF); each quarter of the root zone takes up its share
  of ET (40-30-20-10), so the soil water gets saltier with depth:
      ECsw at the bottom of quarter i = ECw * D / (D - uptake down to i), D = 1/(1-LF)
  Average of the surface and the four boundaries, then ECe = ECsw / 2 (equation 6).
  This reproduces Table 3 (tested), and gives the four layers drawn in 3D.
* Yield potential: FAO-29 Table 4 date palm points, linear in between
  (Maas & Hoffman, equation 10). Less reliable below 50% yield (FAO-29 2.4.3).
Surface irrigation only: FAO-29 gives no drip equivalent.
"""
from __future__ import annotations

from advisor.constants import C


def table3() -> list[dict]:
    return C()["concentration_factors"]["table"]


def x_factor(lf: float) -> float:
    """X from Table 3, exact at the printed LF values."""
    for row in table3():
        if abs(row["lf"] - lf) < 1e-9:
            return row["x"]
    raise ValueError(f"LF {lf} is not a Table 3 row")


def layer_ecsw(ecw: float, lf: float) -> list[float]:
    """Soil-water EC at the surface and at the bottom of each root-zone quarter."""
    d = 1 / (1 - lf)
    out, used = [ecw], 0.0
    for u in C()["concentration_factors"]["uptake_pattern"]:
        used += u
        out.append(ecw * d / (d - used))
    return out


def average_ece_by_method(ecw: float, lf: float) -> float:
    s = layer_ecsw(ecw, lf)
    return sum(s) / len(s) / 2


def yield_potential(ece: float) -> float:
    pts = sorted((r["ece_ds_m"], r["pct"]) for r in C()["date_palm_salt_tolerance"]["yield_potential"])
    if ece <= pts[0][0]:
        return 100.0
    if ece >= pts[-1][0]:
        return 0.0
    for (e0, y0), (e1, y1) in zip(pts, pts[1:]):
        if e0 <= ece <= e1:
            return y0 + (y1 - y0) * (ece - e0) / (e1 - e0)
    return 0.0
