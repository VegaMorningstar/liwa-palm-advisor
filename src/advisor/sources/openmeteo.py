"""Open-Meteo daily forecast (BUILD_SPEC 3, source 1). Data CC BY 4.0, credit Open-Meteo.

Fetches 7 past + 7 forecast days so the engine can compare this week with last week.
"""
from __future__ import annotations

import httpx

URL = "https://api.open-meteo.com/v1/forecast"


def daily(lat: float, lon: float) -> list[dict]:
    r = httpx.get(URL, params={
        "latitude": lat, "longitude": lon, "timezone": "Asia/Dubai", "past_days": 7, "forecast_days": 7,
        "daily": "et0_fao_evapotranspiration,temperature_2m_max,wind_speed_10m_max"}, timeout=30)
    r.raise_for_status()
    d = r.json()["daily"]
    return [{"date": t, "et0_mm": e, "tmax_c": x, "wind_max": w}
            for t, e, x, w in zip(d["time"], d["et0_fao_evapotranspiration"], d["temperature_2m_max"], d["wind_speed_10m_max"])]


def refresh(con) -> dict[str, int]:
    """Store weather for every farm with a location. Returns rows stored per farm."""
    done = {}
    for f in con.execute("SELECT farm_id, lat, lon FROM farms WHERE lat IS NOT NULL"):
        rows = daily(f["lat"], f["lon"])
        for r in rows:
            con.execute("INSERT OR REPLACE INTO weather VALUES (?,?,?,?,?)",
                        (f["farm_id"], r["date"], r["et0_mm"], r["tmax_c"], r["wind_max"]))
        done[f["farm_id"]] = len(rows)
    con.commit()
    return done
