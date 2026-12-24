"""Stage 2: train, select, calibrate and score the demand forecasts."""

import numpy as np

from taxi import evaluate, features, grid, split, train
from taxi.config import DST_HOURS, N_HOURS, N_ZONES, SEED, hour_index

TARGET = "count_aware"  # best estimate of real pickups; every model is scored against it
# Trained on January-September, the model has never seen these month values. The group ablation
# reports what adding them does.
EXCLUDED = features.GROUPS["Month"]
BACKTEST_MONTHS = range(4, 13)
TRIALS = 12
SHAP_ROWS = 20_000
LOCAL_EXAMPLES = [
    ("Weekday evening peak, Midtown Center", 161, "2025-11-19T18"),
    ("Thanksgiving afternoon, Midtown Center", 161, "2025-11-27T15"),
    ("Sunday evening arrivals, JFK Airport", 132, "2025-12-07T20"),
    ("Saturday night, East Village", 79, "2025-12-13T23"),
]


def rmse(y, p) -> float:
    return evaluate.metrics(y, p)["rmse"]


def conformal_offsets(y, low, high, tiers: dict, level: float = 0.8) -> dict[str, float]:
    """How far to widen (or shrink) quantile bands per demand tier to reach `level` coverage."""
    miss = np.maximum(low - y, y - high)
    n = lambda m: m.sum() * y.shape[1]
    return {
        name: float(np.quantile(miss[m], min(1, np.ceil((n(m) + 1) * level) / n(m)), method="higher"))
        for name, m in tiers.items()
        if m.any()
    }


def apply_offsets(low, high, tiers: dict, offsets: dict) -> tuple[np.ndarray, np.ndarray]:
    low, high = low.copy(), high.copy()
    for name, offset in offsets.items():
        low[tiers[name]] -= offset
        high[tiers[name]] += offset
    low = np.maximum(low, 0)
    return low, np.maximum(high, low)


def full_year(active: np.ndarray, hours: np.ndarray, values: np.ndarray, out: np.ndarray | None = None) -> np.ndarray:
    """Place (active zone, hour) values into a (263, 8760) array of NaN."""
    out = np.full((N_ZONES, N_HOURS), np.nan, dtype=np.float32) if out is None else out
    out[np.ix_(active, hours)] = values
    return out


def run(counts: np.ndarray, log=print) -> dict:
    geometry = grid.zone_geometry()
    zones = features.zone_attributes(geometry["xy"])
    train_h, tune_h, cal_h, test_h = (split.split_hours(s) for s in ("train", "tune", "calibrate", "test"))
    train_end = split.SPLITS["train"][1]
    y_all = grid.demand(counts, TARGET)
    active = np.flatnonzero(y_all[:, : hour_index("2025-04-01")].sum(axis=1) > 0)
    y = y_all[active]
    tiers = evaluate.tier_masks(y[:, :train_end].mean(axis=1))

    def panel(arm: str, horizon: int) -> train.Panel:
        d = grid.demand(counts, arm)
        X, names = features.build(d, horizon, geometry["touches"], zones, train_end)
        return train.Panel(X[active], d[active], names).without(EXCLUDED)

    # The naive forecast is the same hour one week earlier, for both horizons.
    naive = y[:, test_h - 168]
    out = {"active": active, "tiers": tiers, "test_hours": test_h, "naive": naive, "zone_mean": y[:, :train_end].mean(axis=1)}

    # Parameter search on the 1-hour model, scored on October 1-15.
    p1 = panel(TARGET, 1)
    trials = train.search(p1, train_h, tune_h, TRIALS, rmse)
    params = trials[0]["params"]
    out["search"] = trials
    log(f"  search: tuning RMSE {trials[-1]['score']:.2f} to {trials[0]['score']:.2f}, best {params}")

    # Feature-group ablation on the same window.
    full = train.Panel(p1.X, p1.y, p1.names)
    groups = {"All features": trials[0]["score"]}
    for name, members in features.GROUPS.items():
        candidate = full if members == EXCLUDED else p1.without(members)
        model, _ = train.fit(candidate, train_h, train.POINT | params, stop_hours=tune_h)
        groups[name] = rmse(p1.y[:, tune_h], train.predict(model, candidate, tune_h))
    out["group_ablation"] = groups
    log("  feature groups: " + ", ".join(f"{k} {v:.2f}" for k, v in groups.items()))

    # Hygiene ablation: each arm learns from its own version of the data.
    out["arms"] = {}
    for arm in grid.ARMS:
        p = p1 if arm == TARGET else panel(arm, 1)
        model, rounds = train.fit(p, train_h, train.POINT | params, stop_hours=tune_h)
        out["arms"][arm] = train.predict(model, p, test_h)
        if arm == TARGET:
            point_1h, rounds_1h = model, rounds
    out["raw_target"] = grid.demand(counts, "raw")[active][:, test_h]
    log("  arms: " + ", ".join(f"{a} {rmse(y[:, test_h], p):.3f}" for a, p in out["arms"].items()))

    # Global and local attribution for the 1-hour model.
    rng = np.random.default_rng(SEED)
    cells = np.sort(rng.choice(len(active) * len(test_h), SHAP_ROWS, replace=False))
    rows = p1.rows(test_h)
    out["shap"] = {
        "features": p1.features(),
        "cells": cells,
        "values": rows[cells],
        "contributions": train.shap_values(point_1h, rows[cells])[0],
    }
    out["explain"] = {}
    for label, zone, stamp in LOCAL_EXAMPLES:
        z, h = int(np.flatnonzero(active == zone - 1)[0]), int(np.flatnonzero(test_h == hour_index(stamp))[0])
        contribution, base = train.shap_values(point_1h, rows[[z * len(test_h) + h]])
        out["explain"][label] = {
            "zone": zone, "time": stamp, "base": float(base[0]), "contributions": contribution[0],
            "values": rows[z * len(test_h) + h], "actual": float(y[z, test_h[h]]),
            "predicted": float(out["arms"][TARGET][z, h]),
        }

    # Both horizons: frozen test forecast, calibrated 80% band, monthly rolling backtest.
    out["horizons"] = {}
    for horizon in features.HORIZONS:
        if horizon == 1:
            p, rounds, point = p1, rounds_1h, out["arms"][TARGET]
        else:
            p = panel(TARGET, horizon)
            model, rounds = train.fit(p, train_h, train.POINT | params, stop_hours=tune_h)
            point = train.predict(model, p, test_h)
        bands, _ = train.fit(p, train_h, train.QUANTILE | params, stop_hours=tune_h)
        cal, test = (np.sort(train.predict(bands, p, h), axis=-1) for h in (cal_h, test_h))
        offsets = conformal_offsets(y[:, cal_h], cal[..., 0], cal[..., 1], tiers)
        low, high = apply_offsets(test[..., 0], test[..., 1], tiers, offsets)

        backtest = np.full((N_ZONES, N_HOURS), np.nan, dtype=np.float32)
        mean_column = p.names.index("zone_mean")
        clean = features.smooth_clock_change(y)
        for month in BACKTEST_MONTHS:
            start = hour_index(f"2025-{month:02d}-01")
            fold = train.Panel(p.X.copy(), p.y, p.names, p.columns)
            fold.X[..., mean_column] = clean[:, :start].mean(axis=1)[:, None]
            model, _ = train.fit(fold, split.hours(split.WARMUP, start), train.POINT | params, rounds=rounds)
            hours = split.month_hours(month)
            full_year(active, hours, train.predict(model, fold, hours), backtest)
        out["horizons"][horizon] = {
            "point": point, "low": low, "high": high, "rounds": rounds,
            "raw_low": test[..., 0], "raw_high": test[..., 1], "offsets": offsets, "backtest": backtest,
        }
        log(f"  {horizon}h ahead: test RMSE {rmse(y[:, test_h], point):.3f}, naive {rmse(y[:, test_h], naive):.3f}")
    out["y"] = y_all
    out["device"] = train.device()
    out["excluded_hours"] = list(DST_HOURS)
    return out
