"""Weather that a farm can still prepare for: dangerous heat for animals, extreme heat, rain.

Limits, corrections and sources are in data/fao_constants.yaml (hazards). Three rules keep the messages worth reading:
  * a limit that Liwa passes on most summer days is not a warning. The published "extreme" heat index for sheep and goats
    (86) is reached on about 63 days a year here, so the animal warning also needs a night that does not cool down
    (index 81, the published recovery limit): about 19 days a year.
  * two weather models are averaged, after taking off the error each one makes at real thermometers, and the extra error
    they make in Liwa itself (from the readings of its air base in 2017 and 2019).
  * a warning is sent a little before the line (margin), because a missed day costs more than a day that stops just short.
  * nothing is sent that real instruments do not back. scripts/farmwatch/weather_check.py compares the two-day forecast
    with five stations. Strong-wind warnings missed four windy days in five, or were wrong two times in three, so there are none.
"""
from __future__ import annotations

from dataclasses import dataclass
from statistics import mean

from advisor.constants import C


@dataclass(frozen=True)
class Hazard:
    kind: str          # animals | heat | rain | locust | pest
    day: str           # ISO date it starts
    value: float       # what the message prints: °C or mm


def thi(t_c: float, rh: float) -> float:
    """Temperature-humidity index on the Fahrenheit-style scale the sheep and goat limits are published in (NRC 1971)."""
    return 0.8 * t_c + rh / 100 * (t_c - 14.4) + 46.4


def find(hours: list[dict], animals: bool, today: str) -> list[Hazard]:
    """hours: {time "YYYY-MM-DDTHH:MM", model: {"t", "rh", "rain"}, ...}. First day of each hazard within the lead time.
    A day on which any model has a missing hour is skipped, never guessed."""
    h = C()["hazards"]
    models = list(h["models"])
    by: dict[str, dict[int, dict]] = {}
    for x in hours:
        by.setdefault(x["time"][:10], {})[int(x["time"][11:13])] = x
    later = sorted(by)
    here, margin = h["liwa"], h["margin"]
    out: list[Hazard] = []

    def vals(m: str, day: str | None, key: str, hrs=range(24)) -> list[float] | None:
        got = [((by.get(day, {}).get(i) or {}).get(m) or {}).get(key) for i in hrs]
        return None if any(v is None for v in got) else got

    def average(one) -> float | None:
        v = [one(m, h["models"][m]) for m in models]
        return None if any(x is None for x in v) else mean(v)

    def add(kind: str, day: str, value: float) -> None:
        if kind not in {x.kind for x in out}:
            out.append(Hazard(kind, day, round(value, 1)))

    for d in [d for d in later if d >= today][: h["lead_days"] + 1]:
        nxt = next((x for x in later if x > d), None)

        def hottest(m, off):
            t = vals(m, d, "t")
            return None if t is None else max(t) - off["tmax"] - here["tmax"]

        def day_index(m, off):
            t, r = vals(m, d, "t"), vals(m, d, "rh")
            return None if t is None or r is None else max(thi(a, b) for a, b in zip(t, r)) - off["day"] - here["day"]

        def night_index(m, off):
            parts = [vals(m, d, "t", range(19, 24)), vals(m, nxt, "t", range(8)), vals(m, d, "rh", range(19, 24)), vals(m, nxt, "rh", range(8))]
            if any(p is None for p in parts):
                return None
            return min(thi(a, b) for a, b in zip(parts[0] + parts[1], parts[2] + parts[3])) - off["night"] - here["night"]

        def rain(m, _):
            r = vals(m, d, "rain")
            return None if r is None else sum(r)
        top, peak, low, wet = (average(f) for f in (hottest, day_index, night_index, rain))
        if top is None or wet is None:
            print(f"hazards: {d} skipped, a weather model has missing hours")     # visible in the job log, never guessed
        if animals and None not in (top, peak, low) and peak >= h["animals_thi_day"] - margin["animals"] and low >= h["animals_thi_night"] - margin["animals"]:
            add("animals", d, top)
        if top is not None and top >= h["heat_tmax_c"] - margin["heat"]:
            add("heat", d, top)
        if wet is not None and wet >= h["rain_mm"]:
            add("rain", d, wet)
    return out
