"""Run the detector over one month and reduce it to small aggregates.

Trip rows never leave the worker: it returns counts, histograms, regression sums and small
samples, and writes only the flagged trips to disk.
"""

import numpy as np
import pandas as pd

from taxi import anomaly, config, ingest
from taxi.anomaly import CLASS_OF_REASON, FLEX_FARE, REASONS, VALID

HISTOGRAMS = {"miles": (0, 40, 400), "minutes": (0, 150, 600), "mph": (0, 80, 320)}
HOLDOUT_MONTHS = (11, 12)


def moments(miles, minutes, fare) -> dict[str, np.ndarray]:
    """Sums that give an exact least-squares fit later, without keeping the trips."""
    X = np.column_stack([np.ones(len(fare)), miles, minutes]).astype(float)
    y = np.asarray(fare, dtype=float)
    return {"XtX": X.T @ X, "Xty": X.T @ y, "yty": np.array(y @ y)}


def score_month(month: int, detector: anomaly.Detector, bounds: dict) -> dict:
    con = ingest.connect(memory="1500MB", threads=4)
    query = anomaly.trips_query(ingest.month_path(month))
    t = con.execute(f"SELECT * FROM ({query}) ORDER BY row_id").fetchnumpy()
    t = {k: np.asarray(v) for k, v in t.items()}
    reason, score = detector.classify(t)
    cls = CLASS_OF_REASON[reason]

    mapped = t["pu"] <= config.N_ZONES
    cell = (cls.astype(np.int64) * config.N_ZONES + t["pu"] - 1) * config.N_HOURS + t["hour_idx"]
    counts = np.bincount(cell[mapped], minlength=3 * config.N_ZONES * config.N_HOURS)

    valid = reason == VALID
    old_rules = (t["fare"] > 0) & (t["miles"] > 0) & (t["minutes"] > 0)
    metered = t["payment_type"] != FLEX_FARE
    arms = {"raw": np.ones(len(cls), dtype=bool), "old_rules": old_rules, "filtered": valid}
    with np.errstate(divide="ignore", invalid="ignore"):
        values = {"miles": t["miles"], "minutes": t["minutes"], "mph": t["miles"] / (t["minutes"] / 60)}

    flagged = np.flatnonzero(~valid)
    pd.DataFrame(
        {k: t[k][flagged] for k in ("row_id", "pu", "dz", "hour_idx", "payment_type", "miles", "minutes", "fare")}
        | {
            "reason": pd.Categorical.from_codes(reason[flagged], REASONS),
            "score": score[flagged],
            "month": np.int8(month),
        }
    ).to_parquet(config.INTERIM / f"quarantine_{month:02d}.parquet", compression="zstd", index=False)

    rng = np.random.default_rng([config.SEED, month])
    zone_n = lambda mask: np.bincount(t["pu"][mask], minlength=266)
    return {
        "month": month,
        "counts": counts.reshape(3, config.N_ZONES, config.N_HOURS).astype(np.int32),
        "reason": np.bincount(reason, minlength=len(REASONS)),
        "reason_by_hour": np.bincount(
            reason.astype(int) * 24 + t["hour_idx"] % 24, minlength=len(REASONS) * 24
        ).reshape(-1, 24),
        # The old rule and the new detector on the same trips: those that pass the old cleaning.
        "zone_trips": zone_n(old_rules),
        "zone_iqr": zone_n(old_rules & anomaly.iqr_flags(t, bounds)),
        "zone_flagged": zone_n(old_rules & ~valid),
        "histograms": {
            k: np.histogram(np.clip(values[k][valid], lo, hi), bins=n, range=(lo, hi))[0]
            for k, (lo, hi, n) in HISTOGRAMS.items()
        },
        "fare_sums": {
            f"{scope}/{arm}": moments(*(t[c][m & s] for c in ("miles", "minutes", "fare")))
            for arm, m in arms.items()
            for scope, s in {"all": np.ones(len(cls), dtype=bool), "metered": metered}.items()
        },
        "holdout": sample_trips(t, reason, score, metered & (t["row_id"] % 40 == 0))
        if month in HOLDOUT_MONTHS
        else None,
        "scatter": pd.concat(
            [
                sample_trips(t, reason, score, pick(rng, np.flatnonzero(valid), 170)),
                *(
                    sample_trips(t, reason, score, pick(rng, np.flatnonzero(reason == r), 25))
                    for r in range(1, len(REASONS))
                ),
            ]
        ),
    }


def pick(rng: np.random.Generator, rows: np.ndarray, n: int) -> np.ndarray:
    return np.sort(rng.choice(rows, size=min(n, len(rows)), replace=False))


def sample_trips(t: dict, reason, score, rows) -> pd.DataFrame:
    out = pd.DataFrame({k: t[k][rows] for k in ("pu", "dz", "hour_idx", "payment_type", "miles", "minutes", "fare", "rule")})
    return out.assign(reason=reason[rows], score=score[rows])
