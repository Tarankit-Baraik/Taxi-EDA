"""Forecast metrics, uncertainty around them, and a fleet-placement simulation."""

import numpy as np
from scipy.special import gammaln

TIERS = {"Busy (50+ per hour)": (50, np.inf), "Medium (5-50)": (5, 50), "Quiet (under 5)": (0, 5)}


def smape(y: np.ndarray, p: np.ndarray) -> float:
    """Symmetric MAPE in percent, on whole trips. A correct zero counts as no error."""
    p = np.round(p)
    total = np.abs(y) + np.abs(p)
    return 100 * float(np.mean(np.divide(2 * np.abs(p - y), total, out=np.zeros_like(total), where=total > 0)))


def metrics(y: np.ndarray, p: np.ndarray) -> dict[str, float]:
    y, p = np.asarray(y, dtype=float), np.asarray(p, dtype=float)
    error = p - y
    actual = y.sum()
    return {
        "rmse": float(np.sqrt(np.mean(error**2))),
        "mae": float(np.mean(np.abs(error))),
        "smape": smape(y, p),
        "wape": 100 * float(np.abs(error).sum() / actual) if actual else float("nan"),
        "bias_pct": 100 * float(error.sum() / actual) if actual else float("nan"),
    }


def tier_masks(zone_mean: np.ndarray) -> dict[str, np.ndarray]:
    return {name: (zone_mean >= lo) & (zone_mean < hi) for name, (lo, hi) in TIERS.items()}


def bootstrap_difference(y, a, b, day: np.ndarray, rng: np.random.Generator, n: int = 2000) -> dict:
    """95% interval for metric(b) - metric(a), resampling whole days. Negative means b is better.

    Hours within a day share weather and events, so single hours are not independent draws.
    """
    days = np.unique(day)
    per_day = lambda e: np.stack([e[:, day == d].sum() for d in days])
    size = np.array([y.shape[0] * (day == d).sum() for d in days])
    sq_a, sq_b, ab_a, ab_b = (per_day(e) for e in ((a - y) ** 2, (b - y) ** 2, np.abs(a - y), np.abs(b - y)))
    pick = rng.integers(0, len(days), size=(n, len(days)))
    total = size[pick].sum(axis=1)
    rmse = np.sqrt(sq_b[pick].sum(axis=1) / total) - np.sqrt(sq_a[pick].sum(axis=1) / total)
    mae = (ab_b[pick].sum(axis=1) - ab_a[pick].sum(axis=1)) / total
    point = {
        "rmse": np.sqrt(sq_b.sum() / size.sum()) - np.sqrt(sq_a.sum() / size.sum()),
        "mae": (ab_b.sum() - ab_a.sum()) / size.sum(),
    }
    return {
        k: {"diff": float(point[k]), "low": float(np.quantile(v, 0.025)), "high": float(np.quantile(v, 0.975))}
        for k, v in {"rmse": rmse, "mae": mae}.items()
    }


def poisson_miss(rate: np.ndarray) -> np.ndarray:
    """Expected absolute miss of a forecast that knows the true rate, when riders arrive at random."""
    rate = np.maximum(np.asarray(rate, dtype=float), 1e-9)
    k = np.floor(rate)
    return 2 * np.exp((k + 1) * np.log(rate) - rate - gammaln(k + 1))


def unserved_share(y: np.ndarray, p: np.ndarray) -> float:
    """Percent of trips missed when as many taxis as trips are placed in proportion to a forecast.

    Each taxi serves one trip in its zone per hour and does not move to another zone.
    """
    total = y.sum(axis=0, keepdims=True)
    p = np.maximum(p, 0)
    placed = total * p / np.maximum(p.sum(axis=0, keepdims=True), 1e-9)
    return 100 * float(np.maximum(y - placed, 0).sum() / y.sum())
