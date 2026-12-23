"""Stage 1: classify every trip as valid, corrupt or not a trip.

Three checks run in order:
1. Physical rules (sql/trips.sql): impossible or missing values, refund twins.
2. Meter check: a metered fare must agree with the trip's own miles and minutes, or with the
   usual fare on that route (this covers flat airport fares).
3. Isolation Forest on log ratios to the route's typical trip, so a long airport trip is not
   "anomalous" just for being long.

Everything is fitted on January-September. Flags mean "suspected": there are no fraud labels.
"""

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest

from taxi import config
from taxi.config import SEED

REASONS = [
    "valid",
    "refund_twin",
    "no_movement",
    "missing_duration",
    "missing_distance",
    "gps_jump",
    "impossible_speed",
    "meter_left_on",
    "negative_fare",
    "extreme_fare",
    "meter_mismatch",
    "route_distance",
    "route_time",
]
METER, ROUTE = REASONS.index("meter_mismatch"), REASONS.index("route_distance")
VALID, CORRUPT, NON_TRIP = 0, 1, 2
# Refund twins and records with no movement are not pickups. Every other flag is a real pickup
# with an unreliable distance, time or fare.
CLASS_OF_REASON = np.array([VALID, NON_TRIP, NON_TRIP] + [CORRUPT] * 10, dtype=np.int8)

INPUTS = ["pu", "dz", "payment_type", "miles", "minutes", "fare"]
TRAIN_MONTHS = range(1, 10)
FLAG_BUDGET = 0.01  # share of remaining training trips the forest may flag
METER_LIMIT = np.log(1.5)  # fare 50% above or a third below both references
MIN_ROUTE_TRIPS = 20
FLEX_FARE = 0  # payment_type 0: price agreed up front, so the fare says nothing about the meter
STEP = 0.04  # ratios are rounded to 4%, which leaves few distinct rows for the forest to score


def trips_query(path: Path) -> str:
    return config.sql("trips").format(
        source=path.as_posix(),
        max_miles=config.MAX_MILES,
        max_mph=config.MAX_MPH,
        max_minutes=config.MAX_MINUTES,
        max_fare=config.MAX_FARE,
    )


def sample_clean_trips(con, paths: dict[int, Path], every: int, offset: int = 0) -> pd.DataFrame:
    """Every n-th rule-passing trip of the training months. Systematic, so it is reproducible."""
    return pd.concat(
        [
            con.execute(
                f"SELECT {', '.join(INPUTS)} FROM ({trips_query(paths[m])}) "
                f"WHERE rule = 0 AND row_id % {every} = {offset} ORDER BY row_id"
            ).df()
            for m in TRAIN_MONTHS
        ],
        ignore_index=True,
    )


def route_reference(trips: pd.DataFrame, centroid_miles: np.ndarray) -> np.ndarray:
    """Typical (miles, minutes, metered fare) per route, shape (266, 266, 3), indexed by LocationID.

    Rare routes borrow from geography: centroid distance times the typical detour, then the
    typical pace and fare line. NaN means there is no basis for an expectation.
    """
    routes = trips.groupby(["pu", "dz"], sort=True).agg(
        n=("miles", "size"), miles=("miles", "median"), minutes=("minutes", "median")
    )
    metered = trips[trips.payment_type != FLEX_FARE]
    fares = metered.groupby(["pu", "dz"], sort=True).agg(n=("fare", "size"), fare=("fare", "median"))
    routes = routes.join(fares["fare"].where(fares["n"] >= MIN_ROUTE_TRIPS))
    common = routes[routes.n >= MIN_ROUTE_TRIPS]

    pu, dz = (common.index.get_level_values(i).to_numpy() for i in (0, 1))
    straight = centroid_miles[pu, dz]
    apart = straight > 0.5
    detour = np.median(common.miles.to_numpy()[apart] / straight[apart])
    pace = np.median(common.minutes / common.miles)
    has_fare = common.fare.notna().to_numpy()
    slope, base = np.polyfit(common.miles[has_fare], common.fare[has_fare], 1)

    ref = np.full((266, 266, 3), np.nan)
    ref[..., 0] = np.where(centroid_miles > 0, centroid_miles * detour, np.nan)
    ref[..., 1] = ref[..., 0] * pace
    ref[pu, dz, 0], ref[pu, dz, 1] = common.miles, common.minutes
    ref[..., 2] = base + slope * ref[..., 0]
    ref[pu[has_fare], dz[has_fare], 2] = common.fare[has_fare]
    return ref


def fit_meter(trips: pd.DataFrame) -> np.ndarray:
    """Fare as base + rate x miles + rate x minutes, refitted without the trips it cannot explain."""
    t = trips[trips.payment_type != FLEX_FARE]
    X = np.column_stack([np.ones(len(t)), t.miles, t.minutes]).astype(float)
    y = t.fare.to_numpy(float)
    keep = np.ones(len(t), dtype=bool)
    for _ in range(6):
        coef = np.linalg.lstsq(X[keep], y[keep], rcond=None)[0]
        keep = np.abs(np.log(y / np.maximum(X @ coef, 1))) < 0.25
    return coef


def ratio_features(trips, ref: np.ndarray, meter: np.ndarray) -> np.ndarray:
    """Log ratios for distance, time, fare and pace. 0 means typical, or no basis to judge.

    Pace (minutes per mile) is the duration-to-distance ratio and the inverse of implied speed,
    so one feature covers both.
    """
    pu, dz, payment, miles, minutes, fare = (np.asarray(trips[c]) for c in INPUTS)
    miles, minutes, fare = (a.astype(float) for a in (miles, minutes, fare))
    expected = ref[pu, dz]
    with np.errstate(divide="ignore", invalid="ignore"):
        distance = np.log(miles / expected[:, 0])
        time = np.log(minutes / expected[:, 1])
        by_route = np.nan_to_num(np.log(fare / expected[:, 2]), nan=9.0)
        by_meter = np.log(fare / np.maximum(meter[0] + meter[1] * miles + meter[2] * minutes, 1))
    closest = np.where(np.abs(by_route) < np.abs(by_meter), by_route, by_meter)
    X = np.column_stack([distance, time, np.where(payment == FLEX_FARE, 0, closest), time - distance])
    X = np.clip(np.nan_to_num(X, nan=0.0, posinf=5, neginf=-5), -5, 5)
    return (np.round(X / STEP) * STEP).astype(np.float32)


@dataclass
class Detector:
    ref: np.ndarray
    meter: np.ndarray
    forest: IsolationForest
    threshold: float = np.inf

    def scores(self, X: np.ndarray) -> np.ndarray:
        """Forest score per row, higher is stranger. Each distinct row is scored once."""
        if len(X) == 0:
            return np.empty(0)
        cells = np.round(X / STEP).astype(np.int64) + 500
        key = cells[:, 0] * 10**9 + cells[:, 1] * 10**6 + cells[:, 2] * 10**3 + cells[:, 3]
        _, first, inverse = np.unique(key, return_index=True, return_inverse=True)
        return -self.forest.score_samples(X[first])[inverse]

    def classify(self, trips) -> tuple[np.ndarray, np.ndarray]:
        """Reason code and forest score per trip. The first check a trip fails gives its reason."""
        reason = np.asarray(trips["rule"]).astype(np.int8).copy()
        score = np.full(len(reason), np.nan, dtype=np.float32)
        ok = np.flatnonzero(reason == 0)
        X = ratio_features({c: np.asarray(trips[c])[ok] for c in INPUTS}, self.ref, self.meter)
        score[ok] = self.scores(X)
        by_forest = score[ok] > self.threshold
        reason[ok[by_forest]] = ROUTE + (np.abs(X[by_forest, 1]) > np.abs(X[by_forest, 0]))
        reason[ok[np.abs(X[:, 2]) > METER_LIMIT]] = METER
        return reason, score


def fit_detector(trips: pd.DataFrame, centroid_miles: np.ndarray, fit_rows: int = 250_000) -> Detector:
    ref, meter = route_reference(trips, centroid_miles), fit_meter(trips)
    X = ratio_features(trips.iloc[:: max(1, len(trips) // fit_rows)], ref, meter)
    forest = IsolationForest(
        n_estimators=100, max_samples=min(8192, len(X)), random_state=SEED, n_jobs=4
    ).fit(X)
    detector = Detector(ref, meter, forest)
    remaining = X[np.abs(X[:, 2]) <= METER_LIMIT]
    detector.threshold = float(np.quantile(detector.scores(remaining), 1 - FLAG_BUDGET))
    return detector


# --- evaluation on injected anomalies ------------------------------------------------------------

def inject(trips: pd.DataFrame, rng: np.random.Generator, share: float = 0.02) -> pd.DataFrame:
    """Corrupt a random share of metered trips in known ways. Column `injected` holds the cause."""
    out = trips.reset_index(drop=True).copy()
    out["injected"] = "none"
    kinds = {
        "gps_jump": ("miles", 2.5, 6),
        "distance_loss": ("miles", 0.05, 0.3),
        "meter_tampering": ("fare", 1.8, 4),
        "impossible_speed": ("minutes", 0.1, 0.3),
    }
    metered = np.flatnonzero(out.payment_type != FLEX_FARE)
    picked = rng.choice(metered, size=int(share * len(out)), replace=False)
    for rows, (kind, (column, low, high)) in zip(np.array_split(picked, len(kinds)), kinds.items()):
        factor = rng.uniform(low, high, len(rows))
        out.loc[rows, column] = (out.loc[rows, column].to_numpy() * factor).astype(np.float32)
        out.loc[rows, "injected"] = kind
    return out


def attribute_rules(trips) -> np.ndarray:
    """The upper limits of sql/trips.sql, for injected trips that never passed through SQL."""
    return np.asarray(
        (trips["miles"] > config.MAX_MILES)
        | (trips["miles"] / (trips["minutes"] / 60) > config.MAX_MPH)
        | (trips["minutes"] > config.MAX_MINUTES)
        | (trips["fare"] > config.MAX_FARE)
    )


def iqr_bounds(trips: pd.DataFrame) -> dict[str, tuple[float, float]]:
    """The original notebooks' rule: 1.5 IQR fences on citywide values."""
    values = trips.assign(mph=trips.miles / (trips.minutes / 60))
    q1, q3 = (values[["miles", "minutes", "mph", "fare"]].quantile(q) for q in (0.25, 0.75))
    return {c: (float(q1[c] - 1.5 * (q3 - q1)[c]), float(q3[c] + 1.5 * (q3 - q1)[c])) for c in q1.index}


def iqr_flags(trips, bounds: dict) -> np.ndarray:
    miles, minutes, fare = (np.asarray(trips[c], dtype=float) for c in ("miles", "minutes", "fare"))
    with np.errstate(divide="ignore", invalid="ignore"):
        values = {"miles": miles, "minutes": minutes, "mph": miles / (minutes / 60), "fare": fare}
    return np.any([(values[c] < lo) | (values[c] > hi) for c, (lo, hi) in bounds.items()], axis=0)


def benchmark_detectors(detector: Detector, trips: pd.DataFrame, bounds: dict) -> list[dict]:
    """Precision and recall on injected anomalies, on trips the detector was not fitted on."""
    t = inject(trips, np.random.default_rng(SEED))
    truth = (t.injected != "none").to_numpy()
    X = ratio_features(t, detector.ref, detector.meter)
    rules = attribute_rules(t)
    meter = rules | (np.abs(X[:, 2]) > METER_LIMIT)
    methods = {
        "Citywide IQR (original notebooks)": iqr_flags(t, bounds),
        "Physical rules only": rules,
        "Rules + meter check": meter,
        "Rules + meter check + Isolation Forest": meter | (detector.scores(X) > detector.threshold),
    }
    kinds = sorted(set(t.injected) - {"none"})
    return [
        {
            "method": name,
            "flagged_pct": round(100 * float(flag.mean()), 2),
            # Genuine anomalies already in the sample count as false positives, so this is a floor.
            "precision": round(float(truth[flag].mean()), 3),
            "recall": round(float(flag[truth].mean()), 3),
            "recall_by_kind": {k: round(float(flag[(t.injected == k).to_numpy()].mean()), 3) for k in kinds},
        }
        for name, flag in methods.items()
    ]
