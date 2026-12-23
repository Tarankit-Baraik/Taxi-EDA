"""Curated EDA: demand patterns, hypothesis tests and the fare-model check on data hygiene.

Tests compare days, not trips. With 48 million trips every difference is "significant", so
each result carries an effect size, and p-values are Holm-adjusted.
"""

import numpy as np
import pandas as pd
from scipy import stats

from taxi import config, ingest
from taxi.config import FEDERAL_HOLIDAYS, MONTHS
from taxi.score import HISTOGRAMS

HOLDOUT_LIMIT = 5.0


def by_day(y: np.ndarray) -> np.ndarray:
    """Citywide pickups shaped (365 days, 24 hours)."""
    return y.sum(axis=0).reshape(365, 24).astype(float)


def holm(p_values: list[float]) -> list[float]:
    order = np.argsort(p_values)
    scaled = np.array(p_values)[order] * np.arange(len(order), 0, -1)
    adjusted = np.empty(len(order))
    adjusted[order] = np.minimum(np.maximum.accumulate(scaled), 1)
    return adjusted.tolist()


def rank_biserial(a, b) -> float:
    """-1 to 1: how consistently values in `a` exceed values in `b`."""
    return float(2 * stats.mannwhitneyu(a, b).statistic / (len(a) * len(b)) - 1)


def paired_rank_biserial(diff: np.ndarray) -> float:
    ranks = stats.rankdata(np.abs(diff))
    return float((ranks[diff > 0].sum() - ranks[diff < 0].sum()) / ranks.sum())


def hypothesis_tests(y: np.ndarray) -> list[dict]:
    days = by_day(y)
    dates = pd.date_range(f"{config.YEAR}-01-01", periods=365)
    holiday = dates.isin(pd.DatetimeIndex(FEDERAL_HOLIDAYS))
    weekend = np.asarray(dates.dayofweek >= 5)
    workday = ~weekend & ~holiday
    total, night = days.sum(axis=1), days[:, 0:5].sum(axis=1)
    peak, midday = days[:, 17:20].mean(axis=1), days[:, 10:15].mean(axis=1)

    matched = []
    for d in np.flatnonzero(holiday):
        near = [i for i in (d - 7, d + 7) if 0 <= i < 365 and not holiday[i]]
        matched.append((total[d], np.mean(total[near])))
    on, off = np.array(matched).T

    rows = []

    def add(question, a, b, labels, paired):
        test = stats.wilcoxon(a, b) if paired else stats.mannwhitneyu(a, b)
        rows.append({
            "question": question,
            "test": "Wilcoxon signed-rank" if paired else "Mann-Whitney U",
            "groups": labels,
            "medians": [float(np.median(a)), float(np.median(b))],
            "n": [len(a), len(b)],
            "effect": paired_rank_biserial(a - b) if paired else rank_biserial(a, b),
            "p": float(test.pvalue),
        })

    add("Do weekends have more daily pickups than workdays?", total[weekend & ~holiday], total[workday], ["Weekend", "Workday"], False)
    add("Is late-night demand (midnight-5am) higher on weekends?", night[weekend & ~holiday], night[workday], ["Weekend", "Workday"], False)
    add("On workdays, is the evening peak (5-8pm) busier than midday (10am-3pm)?", peak[workday], midday[workday], ["Evening peak", "Midday"], True)
    add("Do federal holidays differ from the same weekday one week away?", on, off, ["Holiday", "Matched day"], True)
    for row, adjusted in zip(rows, holm([r["p"] for r in rows])):
        row["p_holm"] = adjusted
    return rows


def gini(x: np.ndarray) -> float:
    x = np.sort(x.astype(float))
    n = len(x)
    return float((2 * np.arange(1, n + 1) - n - 1) @ x / (n * x.sum()))


def histogram_summary(months: list[dict]) -> dict:
    """Percentiles and plotting bins for valid trips, from the monthly histograms."""
    out = {}
    for name, (low, high, bins) in HISTOGRAMS.items():
        counts = sum(m["histograms"][name] for m in months)
        edges = np.linspace(low, high, bins + 1)
        share = np.cumsum(counts) / counts.sum()
        out[name] = {
            "percentiles": {f"p{q}": round(float(edges[1:][np.searchsorted(share, q / 100)]), 2) for q in (5, 25, 50, 75, 95, 99)},
            "edges": edges[:: bins // 40].round(3).tolist(),
            "share": (100 * counts.reshape(40, -1).sum(axis=1) / counts.sum()).round(3).tolist(),
        }
    return out


def demand_patterns(y: np.ndarray, counts_raw: np.ndarray, quality: pd.DataFrame) -> dict:
    days = by_day(y)
    dates = pd.date_range(f"{config.YEAR}-01-01", periods=365)
    lookup = ingest.load_zone_lookup().set_index("LocationID")
    zone_total = y.sum(axis=1).astype(float)
    monthly = np.stack([y.reshape(len(y), 365, 24)[:, dates.month == m].sum(axis=(1, 2)) for m in MONTHS])
    busy = zone_total >= 365  # at least one pickup a day
    rank_stability = [
        stats.spearmanr(monthly[i][busy], monthly[i + 1][busy]).statistic for i in range(11)
    ]
    order = np.argsort(-zone_total)
    n_days = np.array([(dates.month == m).sum() for m in MONTHS])
    borough = lookup.Borough.loc[range(1, config.N_ZONES + 1)].to_numpy()
    return {
        "hour_by_weekday": [
            [round(float(days[np.asarray(dates.dayofweek) == d, h].mean())) for h in range(24)] for d in range(7)
        ],
        "monthly": {
            "month": list(MONTHS),
            "pickups_per_day": (monthly.sum(axis=1) / n_days).round().astype(int).tolist(),
            "old_cleaning_per_day": ((quality.n_rows - quality.dropped_by_old_rules).to_numpy() / n_days).round().astype(int).tolist(),
            "raw_per_day": (quality.n_rows.to_numpy() / n_days).round().astype(int).tolist(),
        },
        "concentration": {
            "gini": round(gini(zone_total), 3),
            "top_10_share": round(100 * zone_total[order[:10]].sum() / zone_total.sum(), 1),
            "top_50_share": round(100 * zone_total[order[:50]].sum() / zone_total.sum(), 1),
            "rank_stability": round(float(np.mean(rank_stability)), 3),
            "zero_zone_hours_pct": round(100 * float((y == 0).mean()), 1),
            "cumulative_share": (100 * np.cumsum(zone_total[order]) / zone_total.sum()).round(2).tolist(),
        },
        "boroughs": {
            b: round(100 * float(zone_total[borough == b].sum() / zone_total.sum()), 2)
            for b in ("Manhattan", "Queens", "Brooklyn", "Bronx", "Staten Island", "EWR")
        },
        "top_zones": [
            {"zone": int(i + 1), "name": lookup.Zone[i + 1], "pickups": int(zone_total[i])} for i in order[:10]
        ],
        "total_pickups": int(y.sum(dtype=np.float64)),
    }


# --- does hygiene matter for trip economics? -------------------------------------------------------

def add_moments(months: list[dict], key: str, chosen) -> dict:
    parts = [m["fare_sums"][key] for m in months if m["month"] in chosen]
    return {k: sum(p[k] for p in parts) for k in ("XtX", "Xty", "yty")}


def r_squared(s: dict, columns: list[int]) -> float:
    """R-squared of a least-squares fit of fare on the chosen columns, from sums alone."""
    A, b = s["XtX"][np.ix_(columns, columns)], s["Xty"][columns]
    n, mean = s["XtX"][0, 0], s["Xty"][0] / s["XtX"][0, 0]
    return float(1 - (s["yty"] - b @ np.linalg.solve(A, b)) / (s["yty"] - n * mean**2))


def fare_check(months: list[dict]) -> dict:
    """Fit fare ~ miles + minutes on Jan-Sep metered trips, raw and filtered; score on Nov-Dec.

    Both models face the same holdout trips. Holdout trips are screened with the physical rules
    only, never with the fitted detector, so the screen does not favour the filtered model.
    """
    holdout = pd.concat([m["holdout"] for m in months if m["holdout"] is not None])
    screened = holdout[holdout.rule == 0]
    X = np.column_stack([np.ones(len(screened)), screened.miles, screened.minutes]).astype(float)
    y = screened.fare.to_numpy(float)
    models = {}
    for arm in ("raw", "old_rules", "filtered"):
        s = add_moments(months, f"metered/{arm}", range(1, 10))
        coef = np.linalg.solve(s["XtX"], s["Xty"])
        error = np.abs(X @ coef - y)
        models[arm] = {
            "coefficients": {"base": float(coef[0]), "per_mile": float(coef[1]), "per_minute": float(coef[2])},
            "mae": float(error.mean()),
            "median_error": float(np.median(error)),
            "within_5_dollars_pct": 100 * float((error <= HOLDOUT_LIMIT).mean()),
        }
    return {
        "holdout_trips": len(screened),
        "models": models,
        "fare_distance_r2": {
            arm: r_squared(add_moments(months, f"all/{arm}", MONTHS), [0, 1]) for arm in ("raw", "old_rules", "filtered")
        },
    }
