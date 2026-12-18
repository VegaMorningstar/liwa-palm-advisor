"""A farm boundary drawn on the website map and sent over WhatsApp ("BOUNDARY 1p4k.2iy_1p5a.2j0_...").

The same short code as in site/assets/dash/draw.js: corners joined by "_", each corner "east.north" in steps of 0.00001 degrees
(about a metre) from 53 E, 22 N, written in base 36. A code that is not a sensible farm is refused, never repaired.

    python -m advisor.boundary > partner_boundaries.geojson      every stored boundary, for a GIS or the next run of the field map
"""
from __future__ import annotations

import json
import math
import re

CODE = re.compile(r"\bboundary\s*:?\s*([0-9a-z]+\.[0-9a-z]+(?:_[0-9a-z]+\.[0-9a-z]+)+)", re.I)
BOX = (53.25, 22.8, 54.4, 23.45)          # the area the farm map covers
MIN_HA, MAX_HA, MAX_CORNERS = 0.2, 600, 80


def decode(code: str) -> list[tuple[float, float]] | None:
    """Corners as (lon, lat), or None when the code is damaged, outside the map, crossing itself, or not the size of a farm."""
    try:
        pts = [(53 + int(a, 36) / 1e5, 22 + int(b, 36) / 1e5) for a, b in (q.split(".") for q in code.lower().split("_"))]
    except ValueError:
        return None
    if not 3 <= len(pts) <= MAX_CORNERS or not all(BOX[0] <= x <= BOX[2] and BOX[1] <= y <= BOX[3] for x, y in pts):
        return None
    return pts if MIN_HA <= hectares(pts) <= MAX_HA and not crosses(pts) else None


def hectares(pts: list[tuple[float, float]]) -> float:
    c = math.cos(math.radians(sum(y for _, y in pts) / len(pts))) * 111320
    q = [((x - pts[0][0]) * c, (y - pts[0][1]) * 110700) for x, y in pts]
    return abs(sum(x * v - u * y for (x, y), (u, v) in zip(q, q[1:] + q[:1]))) / 2e4


def crosses(p: list[tuple[float, float]]) -> bool:
    side = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0  # noqa: E731
    n = len(p)
    return any(side(p[i], p[(i + 1) % n], p[j]) != side(p[i], p[(i + 1) % n], p[(j + 1) % n]) and side(p[j], p[(j + 1) % n], p[i]) != side(p[j], p[(j + 1) % n], p[(i + 1) % n])
               for i in range(n) for j in range(i + 2, n) if not (i == 0 and j == n - 1))


def export(con) -> dict:
    """Boundaries of real farms only; demo farms are left out."""
    rows = con.execute("SELECT farm_id, boundary, boundary_at FROM farms WHERE boundary IS NOT NULL AND demo_of IS NULL").fetchall()
    return {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"farm_id": r["farm_id"], "drawn": r["boundary_at"], "hectares": round(hectares(p), 2)},
         "geometry": {"type": "Polygon", "coordinates": [[*map(list, p), list(p[0])]]}} for r in rows if (p := decode(r["boundary"]))]}


if __name__ == "__main__":
    from advisor import db
    print(json.dumps(export(db.connect()), indent=1))
