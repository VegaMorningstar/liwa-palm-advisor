"""The statistics behind a field's status. Pure numpy, every function uses only what was known at the time.

A field is judged on its "plant signal": NDVI above the bare dunes (which read SAND_NDVI). Half the plant signal gone
means half the greenness gone, which plain NDVI does not give because sand itself reads about 0.10.

status        what it means
------------  ------------------------------------------------------------------------------------------------
flag          clearly weaker than its own past three years for this time of year, in two pictures in a row
watch         not that far yet, but the odds of a lasting loss within a year are well above normal
normal        as usual for the season
gone          less than a quarter left of the green of its best year (cleared, abandoned, dying, or no longer sown)
crop          rises and falls like a seasonal crop, so a drop is usually a harvest: never alerted
unknown       not enough clear pictures
"""
from __future__ import annotations

import numpy as np

SAND_NDVI = 0.10
BASE_YEARS = 3
FLAG_Z, CLEAR_Z = -2.0, -1.0
FLAG_LOSS = 0.25        # and at least this share of the plant signal gone, so a tiny change in a very steady field is not an alarm
# Both were chosen on 2020 to 2022 and then checked on 2023 to 2026: 84 % of flags were still weak two to eight months later,
# against 70 % if 0.15 were enough (small plots are noisier than the large areas mapped at first).
GONE = 0.25             # less than this share of its best sustained signal left
LOSS = 0.30             # a "lasting loss" for the backtest: 30 % of the plant signal, for a year
MIN_SIGNAL = 0.04       # a field needs this much plant signal in its best years to count as planted at all


def region_effect(x: np.ndarray, months: np.ndarray, orbit: np.ndarray) -> np.ndarray:
    """What a whole scene shares (haze, sun height, rain) is not one field's problem. For every picture: the median,
    over all fields of the same orbit, of how far each is from its own usual for that month. Fields x dates -> same shape."""
    out = np.zeros_like(x)
    for o in np.unique(orbit):
        m = orbit == o
        dev = np.full((m.sum(), x.shape[1]), np.nan, "float32")
        for mo in range(1, 13):
            j = months == mo
            near = np.isin(months, [(mo - 2) % 12 + 1, mo, mo % 12 + 1])
            if j.any():
                dev[:, j] = x[m][:, j] - nanmed(x[m][:, near], 1)[:, None]
        out[m] = np.nan_to_num(nanmed(dev, 0), nan=0)[None, :]
    return out


def nanmed(a: np.ndarray, axis: int) -> np.ndarray:
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return np.nanmedian(a, axis=axis)


def baseline(x: np.ndarray, t: np.ndarray, j: int, floor: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Usual value, spread and count for picture j: the same seven weeks of the previous three years."""
    gap = t[j] - t
    use = np.zeros(len(t), bool)
    for y in range(1, BASE_YEARS + 1):
        use |= np.abs(gap - 365.25 * y) <= 25
    v = x[:, use]
    n = np.isfinite(v).sum(1)
    med = nanmed(v, 1)
    mad = nanmed(np.abs(v - med[:, None]), 1)
    return med, np.maximum(1.4826 * mad, floor), n


def scores(x: np.ndarray, t: np.ndarray, floor: float, min_n: int = 3) -> tuple[np.ndarray, np.ndarray]:
    """z-score against the field's own past, and the share of its usual plant signal that is missing."""
    z, loss = np.full_like(x, np.nan), np.full_like(x, np.nan)
    for j in range(len(t)):
        med, sp, n = baseline(x, t, j, floor)
        ok = n >= min_n
        z[ok, j] = (x[ok, j] - med[ok]) / sp[ok]
        sig = med - SAND_NDVI
        ok &= sig >= MIN_SIGNAL / 2
        loss[ok, j] = -(x[ok, j] - med[ok]) / sig[ok]
    return z, loss


def flags(z: np.ndarray, loss: np.ndarray) -> np.ndarray:
    """Raised by two weak pictures in a row, cleared by two normal ones. Cloudy dates are skipped, not counted."""
    n, d = z.shape
    out = np.zeros((n, d), bool)
    low, high, on = np.zeros(n, int), np.zeros(n, int), np.zeros(n, bool)
    for j in range(d):
        seen = np.isfinite(z[:, j])
        weak = seen & (z[:, j] <= FLAG_Z) & (loss[:, j] >= FLAG_LOSS)
        fine = seen & (z[:, j] > CLEAR_Z)
        low = np.where(seen, np.where(weak, low + 1, 0), low)
        high = np.where(seen, np.where(fine, high + 1, 0), high)
        on = np.where(~on & (low >= 2), True, np.where(on & (high >= 2), False, on))
        out[:, j] = on
    return out


def window_median(x: np.ndarray, t: np.ndarray, end: float, days: float) -> np.ndarray:
    return nanmed(x[:, (t > end - days) & (t <= end)], 1)


def best_past(x: np.ndarray, t: np.ndarray, end: float) -> np.ndarray:
    """The best full year a field has had so far: the highest 12-month median up to `end`."""
    vals = [window_median(x, t, e, 365) for e in np.arange(t[0] + 365, end + 1, 182)]
    return np.nanmax(np.vstack([np.nan_to_num(v, nan=-9) for v in vals] or [np.full(len(x), -9.0)]), axis=0)


def swing(x: np.ndarray, t: np.ndarray, end: float) -> np.ndarray:
    """How much a field rises and falls inside a year, relative to its plant signal. Palms are evergreen and stay low;
    fodder and vegetables are harvested and do not."""
    out = []
    for e in (end, end - 365, end - 730):
        v = x[:, (t > e - 365) & (t <= e)]
        if v.shape[1] < 6:
            continue
        import warnings
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            p90, p10, m = np.nanpercentile(v, 90, 1), np.nanpercentile(v, 10, 1), np.nanmedian(v, 1)
        out.append((p90 - p10) / np.maximum(m - SAND_NDVI, 0.03))
    return nanmed(np.vstack(out), 0) if out else np.full(len(x), np.nan)


def theil_sen(y: np.ndarray, x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Trend per year (median of all pairwise slopes) and the two-sided Mann-Kendall p-value. Rows are fields."""
    from math import erf, sqrt
    i, k = np.triu_indices(len(x), 1)
    d = y[:, k] - y[:, i]
    slope = nanmed(d / (x[k] - x[i]), 1)
    s = np.nansum(np.sign(d), 1)
    n = np.isfinite(y).sum(1)
    var = n * (n - 1) * (2 * n + 5) / 18
    zz = np.where(var > 0, (s - np.sign(s)) / np.sqrt(np.maximum(var, 1)), 0)
    p = np.array([1 - erf(abs(v) / sqrt(2)) for v in zz])
    return np.where(n >= 6, slope, np.nan), np.where(n >= 6, p, np.nan)


def hotspots(z: np.ndarray, xy: np.ndarray, radius: float = 2500) -> np.ndarray:
    """Getis-Ord Gi*: is the neighbourhood of this field (2.5 km) weaker than the region, beyond chance?
    Below about -2: a cluster of weak fields, which points at something shared, such as a well field."""
    from scipy.spatial import cKDTree
    ok = np.isfinite(z)
    out = np.full(len(z), np.nan)
    v, p = np.clip(z[ok], -6, 6), xy[ok]
    n, m, s = len(v), v.mean(), v.std()
    tree = cKDTree(p)
    g = np.empty(n)
    for i, nb in enumerate(tree.query_ball_point(p, radius)):
        k = len(nb)
        g[i] = (v[nb].sum() - m * k) / (s * np.sqrt((n * k - k * k) / (n - 1))) if 3 <= k < n else np.nan
    out[ok] = g
    return out


# ---------------------------------------------------------------- the one-year risk
FEATURES = ("weaker than usual now", "share of usual signal missing", "leaf moisture vs usual", "change over 6 months",
            "change over 2 years", "signal left of its best", "yearly swing", "weak neighbours",
            "cooler than other fields",
            "signal last 2 months", "change over 2 months", "change over 5 months", "signal last year", "change over 1 year",
            "change the year before", "ups and downs last year", "lowest point last year")
MAIN = 9        # the first nine must be known for a field to get a risk; the rest may have gaps


def features(ctx: dict, j: int) -> np.ndarray:
    """Seventeen numbers per field, from pictures up to and including picture j."""
    x, t, z, loss, zm = ctx["x"], ctx["t"], ctx["z"], ctx["loss"], ctx["zm"]
    end = t[j]
    three = (t > end - 100) & (t <= end)
    now = window_median(x, t, end, 100)
    sig = lambda v: np.maximum(v - SAND_NDVI, 0.02)  # noqa: E731
    zn = nanmed(z[:, three], 1)
    best = best_past(x, t, end)
    y1, y2, y3 = (window_median(x, t, end - s, 365) for s in (0, 365, 730))
    half = nanmed(ctx["dev"][:, three], 1) - window_median(ctx["dev"], t, end - 182, 100)
    nb = ctx["nb"]
    fill = np.nan_to_num(np.clip(zn, -6, 6))
    f = np.column_stack([np.clip(zn, -6, 4), np.clip(nanmed(loss[:, three], 1), -1, 1), np.clip(nanmed(zm[:, three], 1), -6, 4),
                         np.clip(half / sig(y1), -1, 1), np.clip((y1 - nanmed(np.vstack([y2, y3]), 0)) / sig(y3), -1, 1),
                         np.clip(sig(now) / sig(best), 0, 1.5), np.clip(swing(x, t, end), 0, 4),
                         np.array([fill[n].mean() if len(n) else 0 for n in nb]), cooling(ctx, end)])
    import warnings
    n1, n2, n3 = window_median(x, t, end, 60), window_median(x, t, end - 60, 90), window_median(x, t, end - 150, 120)
    year = x[:, (t > end - 365) & (t <= end)]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        sd, low = np.nanstd(year, 1), np.nanmin(year, 1)
    return np.column_stack([f, n1, n1 - n2, n2 - n3, y1, y1 - y2, y2 - y3, sd, low - y1])


def cooling(ctx: dict, end: float) -> np.ndarray:
    """How much cooler than the open sand each field was over the last year, against the other fields in the same pictures (°C).
    Small fields have no reading of their own: they get what fields of their greenness usually show."""
    c, tt, x, t = ctx["cool"], ctx["cool_t"], ctx["x"], ctx["t"]
    v = nanmed(c[:, (tt > end - 365) & (tt <= end)], 1)
    g = window_median(x, t, end, 365)
    ok = np.isfinite(v) & np.isfinite(g)
    b = np.polyfit(g[ok], v[ok], 1) if ok.sum() > 100 else (0.0, 0.0)
    return np.clip(np.where(np.isfinite(v), v, np.polyval(b, np.nan_to_num(g))), -6, 6)


def extra_heat(ctx: dict, end: float, days: float = 130) -> np.ndarray:
    """Degrees hotter than fields that are equally green, over the last months: green but hot means it may be thirsty."""
    c, tt, x, t = ctx["cool"], ctx["cool_t"], ctx["x"], ctx["t"]
    k = (tt > end - days) & (tt <= end)
    v, n, g = nanmed(c[:, k], 1), np.isfinite(c[:, k]).sum(1), window_median(x, t, end, days)
    ok = np.isfinite(v) & np.isfinite(g) & (n >= 2)
    b = np.polyfit(g[ok], v[ok], 1)
    return np.where(ok, np.polyval(b, np.nan_to_num(g)) - v, np.nan)


def fit_logistic(X: np.ndarray, y: np.ndarray, ridge: float = 1.0) -> dict:
    """Logistic regression by Newton steps, with a little shrinkage. Small enough to read, no black box."""
    mu, sd = X.mean(0), X.std(0) + 1e-9
    A = np.column_stack([np.ones(len(X)), (X - mu) / sd])
    w = np.zeros(A.shape[1])
    R = np.eye(len(w)) * ridge
    R[0, 0] = 0
    for _ in range(50):
        p = 1 / (1 + np.exp(-A @ w))
        step = np.linalg.solve((A * (p * (1 - p))[:, None]).T @ A + R, A.T @ (y - p) - R @ w)
        w += step
        if np.abs(step).max() < 1e-8:
            break
    return {"mu": mu, "sd": sd, "w": w}


class Boosted:
    """Gradient-boosted trees, the mean of three runs. Better than the logistic regression on the years it never saw
    (both are graded in analyse.py), because trouble often shows as a combination: weak now AND still falling."""

    def __init__(self, X: np.ndarray, y: np.ndarray):
        from sklearn.ensemble import HistGradientBoostingClassifier as Trees
        self.m = [Trees(max_iter=250, learning_rate=0.04, max_leaf_nodes=15, min_samples_leaf=120, l2_regularization=5, random_state=s).fit(X, y) for s in range(3)]

    def predict(self, X: np.ndarray) -> np.ndarray:
        return np.mean([m.predict_proba(X)[:, 1] for m in self.m], 0)


def unseen(X: np.ndarray, y: np.ndarray, field: np.ndarray, folds: int = 5) -> np.ndarray:
    """What the model says about fields it did not learn from: each fifth of the fields is predicted from the other four."""
    out = np.empty(len(X))
    for k in range(folds):
        hold = field % folds == k
        out[hold] = Boosted(X[~hold], y[~hold]).predict(X[hold])
    return out


def predict(m: dict, X: np.ndarray) -> np.ndarray:
    return 1 / (1 + np.exp(-(np.column_stack([np.ones(len(X)), (X - m["mu"]) / m["sd"]]) @ m["w"])))
