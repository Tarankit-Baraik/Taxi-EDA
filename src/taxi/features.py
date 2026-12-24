"""Leakage-free features for predicting pickups in hour t from data up to hour t - horizon."""

import numpy as np
import pandas as pd

from taxi import config, ingest
from taxi.config import DST_HOURS, FEDERAL_HOLIDAYS, N_HOURS

HORIZONS = (1, 24)
LAGS = {1: (1, 2, 24, 168, 336), 24: (24, 25, 48, 168, 336)}
WINDOWS = {"3h": 3, "24h": 24, "7d": 168}
GROUPS = {
    "Recent and daily lags": ("lag_1h", "lag_2h", "lag_24h", "lag_25h", "lag_48h"),
    "Weekly lags": ("lag_168h", "lag_336h", "same_hour_4wk_mean"),
    "Rolling mean and std": tuple(f"roll_{w}_{s}" for w in WINDOWS for s in ("mean", "std")),
    "Neighbouring zones": ("neighbours_latest",),
    "City-wide level": ("city_latest", "city_vs_last_week"),
    "Hour, weekday, holiday": (
        "hour_sin", "hour_cos", "dow_sin", "dow_cos", "is_weekend", "is_holiday", "near_holiday",
    ),
    "Month": ("month_sin", "month_cos"),
    "Zone": ("zone_mean", "zone_x", "zone_y", "is_manhattan", "is_airport"),
}


def shift(y: np.ndarray, k: int) -> np.ndarray:
    """Value k hours earlier, NaN where there is no history."""
    out = np.full(y.shape, np.nan, dtype=np.float32)
    out[..., k:] = y[..., : y.shape[-1] - k]
    return out


def rolling(y: np.ndarray, window: int, lag: int) -> tuple[np.ndarray, np.ndarray]:
    """Mean and std of the `window` hours that end `lag` hours before t."""
    y = y.astype(np.float64)
    pad = np.zeros((len(y), 1))
    c1, c2 = (np.concatenate([pad, np.cumsum(v, axis=1)], axis=1) for v in (y, y * y))
    mean, var = (np.full(y.shape, np.nan) for _ in range(2))
    ends = np.arange(window + lag - 1, y.shape[1]) - lag + 1  # exclusive end of each window
    m = (c1[:, ends] - c1[:, ends - window]) / window
    mean[:, window + lag - 1 :] = m
    var[:, window + lag - 1 :] = (c2[:, ends] - c2[:, ends - window]) / window - m * m
    return mean.astype(np.float32), np.sqrt(np.maximum(var, 0)).astype(np.float32)


def smooth_clock_change(y: np.ndarray) -> np.ndarray:
    """Repair the skipped and the doubled hour before they enter lags, using no later data."""
    y = y.copy()
    skipped, doubled = DST_HOURS
    if y.shape[1] > skipped:
        y[:, skipped] = y[:, skipped - 1]
    if y.shape[1] > doubled:
        y[:, doubled] /= 2
    return y


def calendar() -> dict[str, np.ndarray]:
    t = pd.date_range(f"{config.YEAR}-01-01", periods=N_HOURS, freq="h")
    holidays = pd.DatetimeIndex(FEDERAL_HOLIDAYS)
    near = holidays.union(holidays - pd.Timedelta(days=1)).union(holidays + pd.Timedelta(days=1))
    day = t.normalize()
    angle = lambda x, period: 2 * np.pi * np.asarray(x) / period
    return {
        "hour_sin": np.sin(angle(t.hour, 24)),
        "hour_cos": np.cos(angle(t.hour, 24)),
        "dow_sin": np.sin(angle(t.dayofweek, 7)),
        "dow_cos": np.cos(angle(t.dayofweek, 7)),
        "is_weekend": np.asarray(t.dayofweek >= 5),
        "is_holiday": np.asarray(day.isin(holidays)),
        "near_holiday": np.asarray(day.isin(near) & ~day.isin(holidays)),
        "month_sin": np.sin(angle(t.month - 1, 12)),
        "month_cos": np.cos(angle(t.month - 1, 12)),
    }


def zone_attributes(xy: np.ndarray) -> dict[str, np.ndarray]:
    lookup = ingest.load_zone_lookup().set_index("LocationID").loc[range(1, config.N_ZONES + 1)]
    return {
        "zone_x": xy[:, 0],
        "zone_y": xy[:, 1],
        "is_manhattan": (lookup.Borough == "Manhattan").to_numpy(),
        "is_airport": (lookup.service_zone.isin(["Airports", "EWR"])).to_numpy(),
    }


def build(y: np.ndarray, horizon: int, touches: np.ndarray, zones: dict, fit_until: int):
    """Feature array (zone, hour, feature) and names. `fit_until` bounds the zone averages."""
    clean = smooth_clock_change(y)
    f: dict[str, np.ndarray] = {f"lag_{k}h": shift(clean, k) for k in LAGS[horizon]}

    weeks = np.stack([shift(clean, 168 * k) for k in range(1, 5)])
    known = np.isfinite(weeks)
    with np.errstate(invalid="ignore"):
        f["same_hour_4wk_mean"] = np.where(known, weeks, 0).sum(axis=0) / known.sum(axis=0)
    for name, window in WINDOWS.items():
        f[f"roll_{name}_mean"], f[f"roll_{name}_std"] = rolling(clean, window, horizon)

    degree = touches.sum(axis=1, keepdims=True)
    with np.errstate(invalid="ignore"):
        f["neighbours_latest"] = shift((touches @ clean) / degree, horizon)
    city = clean.sum(axis=0, keepdims=True)
    with np.errstate(invalid="ignore", divide="ignore"):
        ratio = shift(city, horizon) / shift(city, horizon + 168)
    f["city_latest"], f["city_vs_last_week"] = shift(city, horizon), ratio

    f |= {k: np.asarray(v)[None, :] for k, v in calendar().items()}
    f["zone_mean"] = clean[:, :fit_until].mean(axis=1, keepdims=True)
    f |= {k: np.asarray(v)[:, None] for k, v in zones.items()}

    names = [n for group in GROUPS.values() for n in group if n in f]
    X = np.empty((*y.shape, len(names)), dtype=np.float32)
    for i, name in enumerate(names):
        X[..., i] = f[name]
    return X, names
