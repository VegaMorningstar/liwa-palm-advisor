"""Step 4. Every field's status, its one-year risk, and an honest test of both against what really happened.

    python scripts/farmwatch/analyse.py   ->  .cache/farmwatch/result.json (and a printed report)

The test. Stand at the end of every month from 2020 to 2025, use only pictures up to that day, and ask: will this
field's plant signal over the NEXT twelve months be at least 30 % below its LAST twelve? Then look at what happened.
The risk model learns from warnings made up to the end of 2022 and is scored on 2024 and 2025, with a year left out in
between so that no outcome it learned from overlaps the test.
"""
from __future__ import annotations

import json
from datetime import date, timedelta

import model as M
import numpy as np
from cube import CACHE, TRANSFORM
from pyproj import Transformer

EPOCH = date(2017, 1, 1)
# Green places that a look at high-resolution pictures showed are not farms (the 48 fields at the top of the visit list
# were checked one by one on 17 December 2026). By position, because field numbers change if the tracing is rerun.
NOT_FARMS = {(53.7781, 23.1431): "walled facility with lawns", (53.6723, 23.1265): "sports ground and buildings", (53.8300, 23.1493): "walled villa with a garden",
             **dict.fromkeys(((53.7758, 23.1452), (53.7746, 23.1438), (53.7754, 23.1433), (53.7778, 23.1468), (53.7767, 23.1455), (53.7774, 23.1458), (53.7788, 23.1455), (53.7792, 23.1465)),
                             "compound with lawns, roads and a helicopter pad")}


def days(ds) -> np.ndarray:
    return np.array([(date.fromisoformat(str(d)) - EPOCH).days for d in ds], float)


def iso(t: float) -> str:
    return (EPOCH + timedelta(days=float(t))).isoformat()


def load() -> dict:
    o = np.load(CACHE / "obs.npz")
    fs = json.loads((CACHE / "fields.geojson").read_text())["features"]
    dates, t = [str(d) for d in o["dates"]], days(o["dates"])
    mon = np.array([int(d[5:7]) for d in dates])
    out = {"dates": dates, "t": t, "home": o["home"], "raw": o["ndvi"], "green": o["green"], "clear": o["clear"], "fs": fs}
    for k in ("ndvi", "ndmi"):
        out[k] = o[k] - M.region_effect(o[k], mon, o["home"])
    # noise: how far apart are two pictures of the same field at most 12 days apart? Half of that is measurement, not plants.
    x = out["ndvi"]
    gaps = []
    for j in range(1, len(t)):
        for i in range(j - 1, -1, -1):
            if t[j] - t[i] > 12:
                break
            gaps.append(np.abs(x[:, j] - x[:, i]))
    out["noise"] = float(1.4826 * np.nanmedian(np.concatenate(gaps)) / np.sqrt(2))
    xy = np.array([np.mean(np.vstack([np.array(p[0]) for p in ([f["geometry"]["coordinates"]] if f["geometry"]["type"] == "Polygon" else f["geometry"]["coordinates"])]), 0) for f in fs])
    out["lonlat"] = xy
    out["xy"] = np.column_stack(Transformer.from_crs(4326, 32639, always_xy=True).transform(xy[:, 0], xy[:, 1]))
    return out


def auc(y: np.ndarray, p: np.ndarray) -> float:
    from scipy.stats import rankdata
    r = rankdata(p)
    n1 = y.sum()
    return float((r[y].sum() - n1 * (n1 + 1) / 2) / (n1 * (len(y) - n1)))


def main() -> None:
    from scipy.spatial import cKDTree
    d = load()
    x, t, n = d["ndvi"], d["t"], len(d["fs"])
    ids = [f["properties"]["id"] for f in d["fs"]]
    src = np.array([f["properties"]["src"] for f in d["fs"]])
    ha = np.array([f["properties"]["ha"] for f in d["fs"]])
    floor = max(0.012, round(1.5 * d["noise"], 3))
    z, loss = M.scores(x, t, floor)
    zm, _ = M.scores(d["ndmi"], t, floor)
    fl = M.flags(z, loss)
    dev = x - M.nanmed(x, 1)[:, None]
    tree = cKDTree(d["xy"])
    nb = [np.array([k for k in q if k != i][:40], int) for i, q in enumerate(tree.query_ball_point(d["xy"], 1500))]
    th = np.load(CACHE / "thermal.npz")
    cool = th["cool"] - M.nanmed(th["cool"], 0)[None, :]         # against the typical field of the same picture
    ctx = {"x": x, "t": t, "z": z, "loss": loss, "zm": zm, "dev": dev, "nb": nb, "cool": cool, "cool_t": days(th["dates"])}

    # Not every green-looking pixel is a farm. Dark gravel between the dunes reads a little green but bone dry, and towns
    # have street trees. Checked by eye against high-resolution pictures; official palm blocks are always kept.
    best_all = M.best_past(x, t, t[-1])
    gravel = (best_all < 0.17) & (M.nanmed(d["ndmi"], 1) < -0.135) & (src != "official")
    built = (np.array([f["properties"].get("town", 0) for f in d["fs"]]) > 0.5) & (src != "official")
    lab = np.load(CACHE / "labels.npy", mmap_mode="r")
    for (lon, lat) in NOT_FARMS:
        e, nn = Transformer.from_crs(4326, 32639, always_xy=True).transform(lon, lat)
        c, r_ = (int(v) for v in ~TRANSFORM * (e, nn))
        for k in np.unique(lab[r_ - 2:r_ + 3, c - 2:c + 3]):      # every plot traced within 20 to 30 m of that point
            if k:
                built[k - 1] = True
    planted_now = (best_all - M.SAND_NDVI >= M.MIN_SIGNAL) & ~gravel & ~built
    sw_now = M.swing(x, t, t[-1])
    palm = (src == "official") & planted_now
    limit = float(np.nanpercentile(sw_now[palm], 95))

    # ---- walk forward
    month_end = [j for j in range(len(t)) if j + 1 == len(t) or d["dates"][j][:7] != d["dates"][j + 1][:7]]
    sig = lambda v: np.maximum(v - M.SAND_NDVI, 0.005)  # noqa: E731
    walk = []
    for j in month_end:
        if d["dates"][j] < "2020-01" or t[-1] - t[j] < 364:
            continue
        f = M.features(ctx, j)
        best = M.best_past(x, t, t[j])
        past, nxt = M.window_median(x, t, t[j], 365), M.nanmed(x[:, (t > t[j]) & (t <= t[j] + 365)], 1)
        ok = (np.isfinite(f[:, :M.MAIN]).all(1) & np.isfinite(past) & np.isfinite(nxt) & (best - M.SAND_NDVI >= M.MIN_SIGNAL) & ~gravel & ~built
              & (sig(past) / sig(best) >= M.GONE) & (f[:, 6] <= limit))
        y = sig(nxt) / sig(past) <= 1 - M.LOSS
        walk.append({"j": j, "d": d["dates"][j], "i": np.flatnonzero(ok), "X": f[ok], "y": y[ok], "flag": fl[ok, j]})
    cat = lambda ws, k: np.concatenate([w[k] for w in ws])  # noqa: E731
    train = [w for w in walk if w["d"] <= "2022-12-31"]
    test = [w for w in walk if w["d"] >= "2024-01-01"]
    simple = M.fit_logistic(cat(train, "X")[:, :M.MAIN], cat(train, "y").astype(float))      # the yardstick
    m1 = M.Boosted(cat(train, "X"), cat(train, "y"))
    p, y, f1 = m1.predict(cat(test, "X")), cat(test, "y"), cat(test, "flag")
    p_simple = M.predict(simple, cat(test, "X")[:, :M.MAIN])
    base = float(y.mean())
    z_only = -cat(test, "X")[:, 0]
    ytr = cat(train, "y")
    ptr = M.unseen(cat(train, "X"), ytr, cat(train, "i"))
    # the "watch" line is set on the training years, on fields held back from the learning: the risk above which at least 1 in 3 fields really went on to lose a third
    grid = np.quantile(ptr, np.linspace(0.5, 0.999, 300))
    line = next((float(g) for g in grid if ytr[ptr >= g].mean() >= 1 / 3), float(grid[-1]))

    def score(hit):
        return {"warnings": int(hit.sum()), "precision": round(float(y[hit].mean()), 3) if hit.any() else None, "recall": round(float(y[hit].sum() / y.sum()), 3),
                "times_better_than_chance": round(float(y[hit].mean() / base), 1) if hit.any() else None}
    edges = np.array([0, .02, .05, .1, .2, .35, .5, 1.0001])
    rel = [{"from": float(a), "to": min(1.0, float(b)), "n": int(((p >= a) & (p < b)).sum()), "said": round(float(p[(p >= a) & (p < b)].mean()), 3),
            "happened": round(float(y[(p >= a) & (p < b)].mean()), 3)} for a, b in zip(edges, edges[1:]) if ((p >= a) & (p < b)).sum() >= 20]
    curve = []
    for q in np.linspace(0.80, 0.998, 34):
        c = np.quantile(p, q)
        curve.append({"share": round(float(1 - q), 4), "precision": round(float(y[p >= c].mean()), 3), "recall": round(float(y[p >= c].sum() / y.sum()), 3)})

    # lead time: for fields that did have a lasting loss in the test years, how long before it did a warning start?
    risk_m = np.full((n, len(walk)), np.nan)
    for k, w in enumerate(walk):
        risk_m[w["i"], k] = m1.predict(w["X"])
    wt = np.array([t[w["j"]] for w in walk])
    fm = np.array([[fl[i, w["j"]] for w in walk] for i in range(n)])
    events, leads = 0, []
    for i in range(n):
        ev = None
        for j in np.flatnonzero((t >= days(["2023-06-01"])[0]) & (t <= t[-1] - 300)):
            if not np.isfinite(x[i, j]):
                continue
            a, b = x[i, (t > t[j] - 365) & (t < t[j] - 20)], x[i, (t >= t[j]) & (t <= t[j] + 365)]
            if np.isfinite(a).sum() >= 5 and np.isfinite(b).sum() >= 5 and np.nanmedian(a) - M.SAND_NDVI >= M.MIN_SIGNAL \
                    and sig(x[i, j]) <= (1 - M.LOSS) * sig(np.nanmedian(a)) and sig(np.nanmedian(b)) <= (1 - M.LOSS) * sig(np.nanmedian(a)):
                ev = t[j]
                break
        if ev is None or not (sw_now[i] <= limit) or not planted_now[i]:
            continue
        events += 1
        before = [wt[k] for k in range(len(walk)) if ev - 730 <= wt[k] < ev and (risk_m[i, k] >= line or fm[i, k])]
        leads.append((ev - min(before)) / 30.4 if before else 0)
    leads = np.array(leads)

    # A flag is a statement about now, so it gets its own test: was the field still weak 2 to 8 months later?
    still = []
    for i in range(n):
        if not planted_now[i] or sw_now[i] > limit:
            continue
        for j in range(1, len(t)):
            if fl[i, j] and not fl[i, j - 1] and d["dates"][j] >= "2020-01" and t[-1] - t[j] >= 240:
                later = loss[i, (t > t[j] + 60) & (t <= t[j] + 240)]
                if np.isfinite(later).sum() >= 2:
                    still.append(np.nanmedian(later) >= 0.10)

    # ---- today: refit on everything that has an outcome
    m2 = M.Boosted(cat(walk, "X"), cat(walk, "y"))
    last = len(t) - 1
    Xn = M.features(ctx, last)
    okn = np.isfinite(Xn[:, :M.MAIN]).all(1)
    risk = np.where(okn, m2.predict(Xn), np.nan)
    best = M.best_past(x, t, t[-1])
    now = M.window_median(x, t, t[-1], 100)
    left = sig(now) / sig(best)
    recent = np.isfinite(x[:, t > t[-1] - 60]).sum(1)
    med, _, nbase = M.baseline(x, t, last, floor)
    years = np.arange(2017, int(d["dates"][-1][:4]) + 1)
    season = np.column_stack([M.nanmed(x[:, [j for j, q in enumerate(d["dates"]) if q[:4] == str(yy) and q[5:7] in ("10", "11", "12")]], 1) for yy in years])
    slope, pval = M.theil_sen(np.maximum(season - M.SAND_NDVI, 0), years.astype(float))
    hot = M.extra_heat(ctx, t[-1])
    hot_line = float(1.5 * 1.4826 * np.nanmedian(np.abs(hot - np.nanmedian(hot))))
    gi = M.hotspots(M.window_median(z, t, t[-1], 60), d["xy"])
    status = np.full(n, "normal", object)
    status[risk >= line] = "watch"
    status[fl[:, last]] = "flag"
    status[sw_now > limit] = "crop"
    status[left < M.GONE] = "gone"
    status[(recent < 2) | ~np.isfinite(z[:, t > t[-1] - 60]).any(1)] = "unknown"
    status[~planted_now] = "bare"
    # Thin or young planting reads almost like sand. Where the palm classifier is sure (a look at 24 of them showed about
    # 20 real farms), the plot is on the map, but nothing is said about its health and nobody is alerted.
    lab = np.load(CACHE / "labels.npy")
    pp = np.load(CACHE / "palm_prob.npy").astype("float32")
    pp = pp.reshape(lab.shape[0], 2, lab.shape[1], 2).mean((1, 3)) >= 50
    size = np.maximum(np.bincount(lab.ravel(), minlength=n + 1)[1:], 1)
    thin = (status == "bare") & ~gravel & ~built & (src != "official") & (np.bincount(lab.ravel(), weights=pp.ravel(), minlength=n + 1)[1:] / size >= 0.5)
    status[thin] = "unknown"

    # since when? the first picture of the current weak spell
    since = [None] * n
    for i in np.flatnonzero(status == "flag"):
        j = last
        while j > 0 and fl[i, j - 1]:
            j -= 1
        since[i] = d["dates"][j]
    gone_year = [None] * n
    for i in np.flatnonzero(status == "gone"):
        s = sig(season[i]) / sig(best[i])
        k = [a for a in range(len(years)) if np.isfinite(s[a]) and s[a] >= 0.5]
        gone_year[i] = int(years[k[-1]]) if k else None
    r = lambda v, k=3: None if v is None or not np.isfinite(v) else round(float(v), k)  # noqa: E731
    zr = M.window_median(z, t, t[-1], 60)
    lr = M.window_median(loss, t, t[-1], 60)
    zmr = M.window_median(zm, t, t[-1], 60)
    for v in (risk, zr, lr, zmr, left, slope, pval, gi, hot):
        v[thin] = np.nan
    fields = []
    for i in range(n):
        jl = np.flatnonzero(np.isfinite(x[i]))
        fields.append({"id": ids[i], "src": str(src[i]), "ha": float(ha[i]), "lon": r(d["lonlat"][i, 0], 4), "lat": r(d["lonlat"][i, 1], 4), "status": str(status[i]),
                       "risk": r(risk[i]), "z": r(zr[i], 2), "loss": r(lr[i]), "zm": r(zmr[i], 2), "left": r(np.minimum(left[i], 1.2)), "ndvi": r(now[i]), "usual": r(med[i]),
                       "ndmi": r(M.window_median(d["ndmi"][i:i + 1], t, t[-1], 100)[0]), "trend": r(slope[i] / sig(best[i]) * 100, 1), "p": r(pval[i]), "gi": r(gi[i], 2), "hot": r(hot[i], 1),
                       "swing": r(sw_now[i], 2), "since": since[i], "gone": gone_year[i], "nbase": int(nbase[i]), "pass": d["dates"][jl[-1]] if len(jl) else None,
                       "yr": [r((v - M.SAND_NDVI) / sig(best[i]), 2) if np.isfinite(v) else None for v in season[i]]})
    # ten years in two numbers: three-season averages, so that one odd year cannot decide it
    pl = ~np.isin(status, ("bare", "crop", "unknown"))
    was, is_ = (M.nanmed(season[:, [years.tolist().index(v) for v in vs]], 1) - M.SAND_NDVI for vs in ((2018, 2019, 2020), years[-3:].tolist()))
    rel3 = (is_ - was) / np.maximum(np.maximum(was, is_), 0.02)
    change = {"then": "2018-2020", "now": f"{years[-3]}-{years[-1]}", "less_ha": round(float(ha[pl & (rel3 <= -0.2)].sum())), "more_ha": round(float(ha[pl & (rel3 >= 0.2)].sum())),
              "all_ha": round(float(ha[pl & np.isfinite(rel3)].sum()))}
    # what the model leans on: how much worse it grades the test years when one number is shuffled between fields
    rng, Xt, whole, coef = np.random.default_rng(0), cat(test, "X"), auc(y, p), []
    for k, name in enumerate(M.FEATURES):
        Xs = Xt.copy()
        Xs[:, k] = rng.permutation(Xs[:, k])
        coef.append({"name": name, "effect": round(whole - auc(y, m1.predict(Xs)), 4)})
    coef.sort(key=lambda c: -c["effect"])
    count = {s: int((status == s).sum()) for s in ("normal", "watch", "flag", "gone", "crop", "unknown", "bare")}
    res = {"built": date.today().isoformat(), "last": d["dates"][-1], "dates": d["dates"], "noise": round(d["noise"], 4), "floor": floor, "swing_limit": round(limit, 2),
           "watch_line": round(line, 3), "hot_line": round(hot_line, 1), "thermal": {"pictures": len(th["dates"]), "last": str(th["dates"][-1])}, "years": years.tolist(), "counts": count, "left_out": {"gravel": int(gravel.sum()), "town": int(built.sum())},
           "ha": {s: round(float(ha[status == s].sum())) for s in count},
           "backtest": {"from": test[0]["d"], "to": test[-1]["d"], "cases": int(len(y)), "lost": int(y.sum()), "base_rate": round(base, 4), "auc": round(auc(y, p), 3),
                        "auc_z_only": round(auc(y, z_only), 3), "auc_simple": round(auc(y, p_simple), 3), "simple_same_size": score(p_simple >= np.sort(p_simple)[-max(1, int((p >= line).sum()))]), "flag": score(f1), "watch": score(p >= line), "either": score((p >= line) | f1),
                        "top_same_size_as_flag": score(p >= np.sort(p)[-max(1, int(f1.sum()))]), "reliability": rel, "curve": curve,
                        "events": events, "warned_before": round(float((leads > 0).mean()), 3), "warned_3m": round(float((leads >= 3).mean()), 3),
                        "flags_checked": len(still), "flags_still_weak": round(float(np.mean(still)), 3),
                        "median_lead_months": round(float(np.median(leads[leads > 0])), 1) if (leads > 0).any() else None},
           "coef": coef, "change": change, "fields": fields}
    (CACHE / "result.json").write_text(json.dumps(res))
    np.savez_compressed(CACHE / "series.npz", x=x, raw=d["raw"], z=z, fl=fl, dates=np.array(d["dates"]))
    print(json.dumps({k: v for k, v in res.items() if k not in ("fields", "dates")}, indent=1))


if __name__ == "__main__":
    main()
