"""Can the forecast be trusted for the bot's warnings, and how does Liwa differ from the places with thermometers?

    python scripts/farmwatch/weather_check.py            everything (downloads once, then uses the cache)

1. Warnings, as the models gave them two days ahead, against real instruments at five stations, May to September 2024 to
   2026: Al Ain and Sunaynah (inland desert, like Liwa), Zayed International, Al Bateen and Al Maktoum (near the coast).
   Every station and every summer is graded with corrections learned from the OTHER stations in the OTHER summers.
2. Liwa itself. The air base at Liwa (23.65 N, 53.82 E) sent readings until 2022, most of them in 2017 and 2019; since
   then it is listed but silent. Its readings show how much more, or less, a weather model misses there than at the other
   stations in the very same hours. That difference is data/fao_constants.yaml hazards.liwa.
   The check of the method: the same sum for Al Ain, Zayed International and Al Bateen, compared with what is seen there today.

Stations: NOAA Global Historical Climatology Network hourly (GHCNh). Forecasts and ECMWF analyses: Open-Meteo.
More models were tried (GFS, GEM, Meteo-France, AIFS, ECMWF 9 km; December 2026): better in one summer, worse in the next.
"""
from __future__ import annotations

import csv
import sys
import time
from datetime import date, datetime, timedelta
from pathlib import Path

import httpx
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "src"))
from advisor.constants import C  # noqa: E402
from advisor.engine.hazards import thi  # noqa: E402

CACHE = Path(__file__).resolve().parents[2] / ".cache" / "wx"
NOAA = "https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/access/by-year/{y}/psv/GHCNh_{c}_{y}.psv"
# code: (name, lat, lon, readings a full day needs)
STATIONS = {"AEI0000OMAL": ("Al Ain", 24.2617, 55.6092, 18), "MUM00041250": ("Sunaynah", 23.7167, 55.9, 6), "AEI0000OMAA": ("Zayed International", 24.433, 54.6511, 18),
            "AEI0000OMAD": ("Al Bateen", 24.4283, 54.4581, 18), "AEI0000OMDW": ("Al Maktoum", 24.8861, 55.1722, 18)}
INLAND = ("AEI0000OMAL", "MUM00041250")
LIWA = ("AEI0000OMLW", 23.65, 53.82)
START, END = date(2024, 5, 1), date(2026, 10, 1)
N = (END - START).days
DAYS = [START + timedelta(days=i) for i in range(N)]
SUMMER = np.array([5 <= d.month <= 9 for d in DAYS])
YEAR = np.array([d.year for d in DAYS])
LEAD = "_previous_day2"


def get(url: str, f: Path, **params) -> str:
    if not f.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        for k in range(5):
            r = httpx.get(url, params=params or None, timeout=240, follow_redirects=True)
            if r.status_code != 429:
                break
            time.sleep(65)
        if r.status_code == 404:
            f.write_text("")
        else:
            r.raise_for_status()
            f.write_text(r.text, "utf-8")
    return f.read_text("utf-8")


def readings(code: str, years) -> dict[datetime, tuple[float, float]]:
    """Local hour -> mean temperature and relative humidity (from the dew point)."""
    got: dict[datetime, list] = {}
    for y in years:
        for r in csv.DictReader(get(NOAA.format(y=y, c=code), CACHE / f"{code}.{y}.psv").splitlines(), delimiter="|"):
            if r["temperature"] and r["dew_point_temperature"]:
                t = datetime.fromisoformat(r["DATE"]) + timedelta(hours=4, minutes=15)
                got.setdefault(t.replace(minute=0, second=0), []).append((float(r["temperature"]), float(r["dew_point_temperature"])))

    def es(t):
        return np.exp(17.625 * t / (243.04 + t))
    out = {}
    for t, v in got.items():
        a, b = np.mean(v, 0)
        out[t] = (float(a), float(min(100, 100 * es(b) / es(a))))
    return out


def daily(t: np.ndarray, rh: np.ndarray, need: int) -> np.ndarray:
    """Rows: highest index of the day, lowest index of the night after it, highest temperature. NaN where hours are missing."""
    v, out = thi(t, rh), np.full((3, len(t)), np.nan)
    full = np.isfinite(v).sum(1) >= need
    out[0, full], out[2, full] = np.nanmax(v[full], 1), np.nanmax(t[full], 1)
    night = np.hstack([v[:-1, 19:], v[1:, :8]])
    ok = np.isfinite(night).sum(1) >= need / 2
    out[1, :-1][ok] = np.nanmin(night[ok], 1)
    return out


def observed(code: str) -> np.ndarray:
    t, rh = np.full((N, 24), np.nan), np.full((N, 24), np.nan)
    for k, (a, b) in readings(code, range(START.year, END.year + 1)).items():
        i = (k.date() - START).days
        if 0 <= i < N:
            t[i, k.hour], rh[i, k.hour] = a, b
    return daily(t, rh, STATIONS[code][3])


def forecast(model: str, code: str) -> np.ndarray:
    import json
    keys = ("temperature_2m", "relative_humidity_2m")
    q = json.loads(get("https://previous-runs-api.open-meteo.com/v1/forecast", CACHE / f"fc_{model}_{code}.json", latitude=STATIONS[code][1], longitude=STATIONS[code][2],
                       timezone="Asia/Dubai", start_date=START.isoformat(), end_date=(END - timedelta(days=1)).isoformat(), models=model, hourly=",".join(k + LEAD for k in keys)))["hourly"]
    return daily(*(np.array(q[k + LEAD], float).reshape(N, 24) for k in keys), 24)


def warnings(h: dict) -> None:
    obs = {c: observed(c) for c in STATIONS}
    err = {(m, c): forecast(m, c) - obs[c] for m in h["models"] for c in STATIONS}
    print("what each model reads too high (+) or too low (-): day index, night index, hottest hour (mean of the five stations)")
    for m in h["models"]:
        print(f"  {m}", np.round(np.mean([np.nanmean(err[m, c][:, SUMMER], 1) for c in STATIONS], 0), 2).tolist())
    rows = []
    for c in STATIONS:
        for y in sorted(set(YEAR)):
            learn = SUMMER & (YEAR != y)
            f = np.mean([err[m, c] + obs[c] - np.array([np.nanmean(np.concatenate([err[m, x][j][learn] for x in STATIONS if x != c])) for j in range(3)])[:, None] for m in h["models"]], 0)
            ok = SUMMER & (YEAR == y) & np.isfinite(f).all(0) & np.isfinite(obs[c]).all(0)
            rows.append((c, f[:, ok], obs[c][:, ok]))
    ad, an, ht, mg = h["animals_thi_day"], h["animals_thi_night"], h["heat_tmax_c"], h["margin"]
    for name, said, real, near in (
            ("dangerous heat for animals", lambda f: (f[0] >= ad - mg["animals"]) & (f[1] >= an - mg["animals"]), lambda o: (o[0] >= ad) & (o[1] >= an), lambda o: (o[0] >= ad - 1) & (o[1] >= an - 1.5)),
            (f"{ht} C or more", lambda f: f[2] >= ht - mg["heat"], lambda o: o[2] >= ht, lambda o: o[2] >= ht - 1)):
        for where, cs in (("all five stations", STATIONS), ("inland only", INLAND)):
            s, r, q = (np.concatenate([g(f if i == 0 else o) for c, f, o in rows if c in cs]) for i, g in enumerate((said, real, near)))
            print(f"{name}, {where}: {s.sum()} warnings, {100 * (s & r).sum() / s.sum():.0f}% right, {100 * (s & q).sum() / s.sum():.0f}% right or within about a degree; "
                  f"{r.sum()} real days, {100 * (s & r).sum() / r.sum():.0f}% caught")


def liwa() -> None:
    """Miss of the ECMWF analysis at Liwa against its miss at the three long-running stations, in the same hours."""
    import json
    sites = {LIWA[0]: LIWA[1:], **{c: STATIONS[c][1:3] for c in ("AEI0000OMAL", "AEI0000OMAA", "AEI0000OMAD")}}
    obs = {c: readings(c, (2017, 2019)) for c in sites}
    miss = {}
    for c, (la, lo) in sites.items():
        q = json.loads(get("https://archive-api.open-meteo.com/v1/archive", CACHE / f"an_{c}.json", latitude=la, longitude=lo, timezone="Asia/Dubai", start_date="2017-01-01",
                           end_date="2019-12-31", models="ecmwf_ifs", hourly="temperature_2m,relative_humidity_2m"))["hourly"]
        model = {datetime.fromisoformat(t): v for t, v in zip(q["time"], zip(q["temperature_2m"], q["relative_humidity_2m"]))}
        hrs = [t for t in obs[LIWA[0]] if 5 <= t.month <= 9 and t in obs[c] and model.get(t, (None,))[0] is not None]

        def mean(pick, f):
            return float(np.mean([f(*model[t]) - f(*obs[c][t]) for t in hrs if pick(t.hour)]))
        miss[c] = (mean(lambda k: 12 <= k <= 16, lambda t, r: t), mean(lambda k: 12 <= k <= 16, thi), mean(lambda k: k >= 20 or k <= 6, thi))
        print(f"  {STATIONS[c][0] if c in STATIONS else 'Liwa air base'}: hottest hours {miss[c][0]:+.2f} C, day index {miss[c][1]:+.2f}, night index {miss[c][2]:+.2f} ({len(hrs)} hours)")
    rest = [miss[c] for c in sites if c != LIWA[0]]
    print("Liwa against the others (hottest hour, day index, night index):", np.round(np.array(miss[LIWA[0]]) - np.mean(rest, 0), 2).tolist())


if __name__ == "__main__":
    warnings(C()["hazards"])
    print("summer hours at the old Liwa station, 2017 and 2019: ECMWF analysis minus the thermometer")
    liwa()
