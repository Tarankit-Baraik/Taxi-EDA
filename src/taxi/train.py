"""XGBoost fitting: point forecasts, quantiles, parameter search and SHAP values."""

from dataclasses import dataclass, field
from functools import cache

import numpy as np
import xgboost as xgb

from taxi.config import SEED

MAX_ROUNDS = 1500
PATIENCE = 30
BASE = {"tree_method": "hist", "max_bin": 256, "seed": SEED}
POINT = {"objective": "count:poisson", "eval_metric": "poisson-nloglik"}
QUANTILES = (0.1, 0.9)
QUANTILE = {"objective": "reg:quantileerror", "quantile_alpha": list(QUANTILES)}
DEFAULT = {
    "max_depth": 8, "eta": 0.1, "min_child_weight": 10,
    "subsample": 0.8, "colsample_bytree": 0.8, "lambda": 1.0,
}
SEARCH_SPACE = {
    "max_depth": [6, 7, 8, 9, 10],
    "eta": [0.05, 0.07, 0.1],
    "min_child_weight": [1, 10, 30, 100],
    "subsample": [0.6, 0.8, 1.0],
    "colsample_bytree": [0.5, 0.65, 0.8],
    "lambda": [1.0, 5.0, 20.0],
}


@cache
def device() -> str:
    """Use the GPU when XGBoost can train on it, otherwise the CPU."""
    if not xgb.build_info().get("USE_CUDA"):
        return "cpu"
    try:
        data = xgb.DMatrix(np.zeros((4, 1)), np.arange(4))
        xgb.train({"device": "cuda", "tree_method": "hist"}, data, 1)
        return "cuda"
    except xgb.core.XGBoostError:
        return "cpu"


@dataclass
class Panel:
    """Features and target for a block of zones; rows are picked by hour."""

    X: np.ndarray  # (zone, hour, feature)
    y: np.ndarray  # (zone, hour)
    names: list[str]
    columns: list[int] = field(default_factory=list)

    def __post_init__(self):
        self.columns = self.columns or list(range(len(self.names)))

    def without(self, dropped) -> "Panel":
        return Panel(self.X, self.y, self.names, [i for i in self.columns if self.names[i] not in dropped])

    def features(self) -> list[str]:
        return [self.names[i] for i in self.columns]

    def rows(self, hours: np.ndarray) -> np.ndarray:
        return self.X[:, hours][..., self.columns].reshape(-1, len(self.columns))

    def target(self, hours: np.ndarray) -> np.ndarray:
        return self.y[:, hours].ravel()


def fit(panel: Panel, hours, params: dict, rounds: int = MAX_ROUNDS, stop_hours=None) -> tuple[xgb.Booster, int]:
    """Train on `hours`. With `stop_hours`, stop early on them. Returns the model and its rounds."""
    params = BASE | {"device": device()} | params
    train = xgb.QuantileDMatrix(panel.rows(hours), panel.target(hours), max_bin=BASE["max_bin"])
    if stop_hours is None:
        return xgb.train(params, train, rounds), rounds
    check = xgb.QuantileDMatrix(panel.rows(stop_hours), panel.target(stop_hours), ref=train)
    booster = xgb.train(
        params, train, rounds, evals=[(check, "stop")], early_stopping_rounds=PATIENCE, verbose_eval=False
    )
    best = booster.best_iteration + 1
    return booster[:best], best


def predict(booster: xgb.Booster, panel: Panel, hours) -> np.ndarray:
    """Predictions shaped (zone, hour), or (zone, hour, quantile)."""
    p = booster.predict(xgb.DMatrix(panel.rows(hours)))
    return p.reshape(len(panel.y), len(hours), *p.shape[1:])


def search(panel: Panel, train_hours, tune_hours, trials: int, score) -> list[dict]:
    """Seeded random search. `score(y, p)` is minimised on the tuning window. Best first."""
    rng = np.random.default_rng(SEED)
    candidates = [DEFAULT] + [
        {k: v[rng.integers(len(v))] for k, v in SEARCH_SPACE.items()} for _ in range(trials - 1)
    ]
    y = panel.y[:, tune_hours]
    results = []
    for params in candidates:
        booster, rounds = fit(panel, train_hours, POINT | params, stop_hours=tune_hours)
        results.append({"params": params, "rounds": rounds, "score": score(y, predict(booster, panel, tune_hours))})
    return sorted(results, key=lambda r: r["score"])


def shap_values(booster: xgb.Booster, rows: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Exact TreeSHAP on the log scale: contributions (row, feature) and the base value per row."""
    c = booster.predict(xgb.DMatrix(rows), pred_contribs=True)
    return c[:, :-1], c[:, -1]
