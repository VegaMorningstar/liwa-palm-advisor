"""Open-Meteo daily forecast (BUILD_SPEC 3, source 1). Data CC BY 4.0, credit Open-Meteo.

Fetches 7 past + 7 forecast days so the engine can compare this week with last week.
"""
from __future__ import annotations

import httpx

URL = "https://api.open-meteo.com/v1/forecast"
# Replayed over 988 weeks at Liwa (February 2024 to December 2026): this model's forecast of the week's water loss missed by
# 3 % (median); assuming "same as last week" missed by 7 %. Of the weeks that changed by more than 10 %, it had the direction
# right in 98 %. The American model missed by 4 % and read 16 % too high.
ET0_MODEL = "ecmwf_ifs025"


def daily(lat: float, lon: float, timeout: float = 30) -> list[dict]:
    r = httpx.get(URL, params={
        "latitude": lat, "longitude": lon, "timezone": "Asia/Dubai", "past_days": 7, "forecast_days": 7,
        "models": ET0_MODEL, "daily": "et0_fao_evapotranspiration,temperature_2m_max,wind_speed_10m_max"}, timeout=timeout)
    r.raise_for_status()
    d = r.json()["daily"]
    return [{"date": t, "et0_mm": e, "tmax_c": x, "wind_max": w}
            for t, e, x, w in zip(d["time"], d["et0_fao_evapotranspiration"], d["temperature_2m_max"], d["wind_speed_10m_max"])]


def store(con, farm_id: str, rows: list[dict]) -> None:
    for r in rows:
        con.execute("INSERT OR REPLACE INTO weather VALUES (?,?,?,?,?)", (farm_id, r["date"], r["et0_mm"], r["tmax_c"], r["wind_max"]))


def refresh(con) -> dict[str, int]:
    """Store weather for every farm with a location. Returns rows stored per farm."""
    done = {}
    for f in con.execute("SELECT farm_id, lat, lon FROM farms WHERE lat IS NOT NULL"):
        try:
            rows = daily(f["lat"], f["lon"])
        except Exception as e:  # one farm's forecast failing must not stop the others
            print(f"{f['farm_id']}: no forecast ({e})")
            continue
        store(con, f["farm_id"], rows)
        done[f["farm_id"]] = len(rows)
    con.commit()
    return done


def hours(lat: float, lon: float) -> list[dict]:
    """Hourly forecast for the weather warnings, one column per weather model (data/fao_constants.yaml, hazards.models)."""
    from advisor.constants import C
    models = list(C()["hazards"]["models"])
    r = httpx.get(URL, params={"latitude": lat, "longitude": lon, "timezone": "Asia/Dubai", "forecast_days": 5,
                               "hourly": "temperature_2m,relative_humidity_2m,precipitation", "models": ",".join(models)}, timeout=30)
    r.raise_for_status()
    q = r.json()["hourly"]
    return [{"time": t, **{m: {"t": q[f"temperature_2m_{m}"][i], "rh": q[f"relative_humidity_2m_{m}"][i], "rain": q[f"precipitation_{m}"][i]} for m in models}}
            for i, t in enumerate(q["time"])]
