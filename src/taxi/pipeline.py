"""Run everything: `python -m taxi.pipeline`. Resume with `--from anomaly|forecast|explore|export`."""

import argparse
import shutil
import time
from concurrent.futures import ProcessPoolExecutor

import joblib

from taxi import anomaly, contract, explore, export, forecast, grid, ingest, score
from taxi.config import INTERIM, MONTHS, PROCESSED

WORKERS = 3  # each scoring worker needs about 1.5 GB


def stage_data() -> None:
    ingest.download_all()
    con = ingest.connect()
    quality = contract.check_all(con, {m: ingest.month_path(m) for m in MONTHS})
    quality.to_csv(PROCESSED / "quality_by_month.csv", index=False)
    print(f"  contract passed for {quality.n_rows.sum():,} rows")


def stage_anomaly() -> None:
    paths = {m: ingest.month_path(m) for m in MONTHS}
    con = ingest.connect()
    trips = anomaly.sample_clean_trips(con, paths, every=8)
    fresh = anomaly.sample_clean_trips(con, paths, every=160, offset=5)
    con.close()
    detector = anomaly.fit_detector(trips, grid.zone_geometry()["centroid_miles"])
    bounds = anomaly.iqr_bounds(trips)
    benchmark = anomaly.benchmark_detectors(detector, fresh, bounds)
    del trips, fresh

    with ProcessPoolExecutor(WORKERS) as pool:
        months = list(pool.map(score.score_month, MONTHS, [detector] * 12, [bounds] * 12))

    counts = sum(m.pop("counts") for m in months)
    grid.to_frame(counts).to_parquet(PROCESSED / "demand_grid.parquet", compression="zstd", index=False)
    joblib.dump(
        {"counts": counts, "months": months, "benchmark": benchmark, "iqr_bounds": bounds, "meter": detector.meter},
        INTERIM / "scored.joblib",
        compress=3,
    )
    flagged = 1 - sum(m["reason"][0] for m in months) / sum(m["reason"].sum() for m in months)
    print(f"  {counts.sum():,} mapped pickups, {100 * flagged:.1f}% of records flagged")


def stage_forecast() -> None:
    counts = joblib.load(INTERIM / "scored.joblib")["counts"]
    joblib.dump(forecast.run(counts), INTERIM / "forecast.joblib", compress=3)


def stage_explore() -> None:
    counts = joblib.load(INTERIM / "scored.joblib")["counts"]
    joblib.dump(explore.run(counts, joblib.load(INTERIM / "forecast.joblib")), INTERIM / "explore.joblib", compress=3)


def stage_export() -> None:
    size = export.run(*(joblib.load(INTERIM / f"{name}.joblib") for name in ("scored", "forecast", "explore")))
    if size > export.MAX_TOTAL_MB:
        raise RuntimeError(f"artifacts are {size:.1f} MB, over the {export.MAX_TOTAL_MB} MB budget")
    print(f"  {size:.1f} MB of validated JSON in web/public/data")


STAGES = {"data": stage_data, "anomaly": stage_anomaly, "forecast": stage_forecast, "explore": stage_explore, "export": stage_export}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from", dest="start", choices=STAGES, default="data", help="first stage to run")
    parser.add_argument("--only", action="store_true", help="run just that stage")
    args = parser.parse_args()
    INTERIM.mkdir(parents=True, exist_ok=True)
    PROCESSED.mkdir(parents=True, exist_ok=True)

    names = list(STAGES)
    chosen = names[names.index(args.start) :]
    for name in chosen[:1] if args.only else chosen:
        started = time.time()
        print(f"[{name}]", flush=True)
        STAGES[name]()
        print(f"  done in {time.time() - started:.0f}s", flush=True)
    shutil.rmtree(INTERIM / "duckdb_tmp", ignore_errors=True)


if __name__ == "__main__":
    main()
