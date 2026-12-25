"""Turn pipeline results into the small static JSON files the dashboard reads."""

import hashlib
import json
import platform
import shutil
import subprocess
from datetime import datetime, timezone
from functools import cache
from importlib.metadata import version

import jsonschema
import joblib
import numpy as np
import pandas as pd
import shapely

from taxi import anomaly, config, evaluate, features, forecast, grid, ingest, split, stats
from taxi.anomaly import CLASS_OF_REASON, NON_TRIP, REASONS
from taxi.config import FEDERAL_HOLIDAYS, MONTHS, N_ZONES, SEED, WEB_DATA

MAX_TOTAL_MB = 25
WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
FEATURE_LABELS = {
    "lag_1h": "Pickups 1 hour ago", "lag_2h": "Pickups 2 hours ago", "lag_24h": "Pickups 24 hours ago",
    "lag_25h": "Pickups 25 hours ago", "lag_48h": "Pickups 48 hours ago",
    "lag_168h": "Same hour last week", "lag_336h": "Same hour two weeks ago",
    "same_hour_4wk_mean": "Same hour, 4-week average",
    "roll_3h_mean": "3-hour average", "roll_3h_std": "3-hour variability",
    "roll_24h_mean": "24-hour average", "roll_24h_std": "24-hour variability",
    "roll_7d_mean": "7-day average", "roll_7d_std": "7-day variability",
    "neighbours_latest": "Neighbouring zones, latest hour",
    "city_latest": "Citywide pickups, latest hour", "city_vs_last_week": "Citywide level vs last week",
    "hour_sin": "Hour of day (sin)", "hour_cos": "Hour of day (cos)",
    "dow_sin": "Weekday (sin)", "dow_cos": "Weekday (cos)", "is_weekend": "Weekend",
    "is_holiday": "Federal holiday", "near_holiday": "Day next to a holiday",
    "month_sin": "Month (sin)", "month_cos": "Month (cos)",
    "zone_mean": "Zone's average demand", "zone_x": "Zone position (east-west)",
    "zone_y": "Zone position (north-south)", "is_manhattan": "In Manhattan", "is_airport": "Airport zone",
}


def number(x, digits: int = 3):
    """Plain JSON number, or None for NaN. Whole values lose the decimal point."""
    x = float(x)
    if not np.isfinite(x):
        return None
    x = round(x, digits)
    return int(x) if x == int(x) else x


def clean(value, digits: int = 3):
    """Convert NumPy containers and scalars to compact JSON types."""
    if isinstance(value, dict):
        return {str(k): clean(v, digits) for k, v in value.items()}
    if isinstance(value, (list, tuple, np.ndarray, pd.Series)):
        return [clean(v, digits) for v in value]
    if isinstance(value, (bool, np.bool_)):
        return bool(value)
    if isinstance(value, (int, float, np.number)):
        return number(value, digits)
    return value


def p_label(p: float) -> str:
    return "< 0.001" if p < 0.001 else f"{p:.3f}"


def forecast_numbers(a: np.ndarray) -> list:
    """Forecasts of 5 or more as whole trips, smaller ones to one decimal, to keep files small."""
    return clean(np.where(a >= 5, np.round(a), np.round(a, 1)), 1)


@cache
def validator(schema: str) -> jsonschema.Draft202012Validator:
    text = (config.SCHEMAS / f"{schema}.schema.json").read_text(encoding="utf-8")
    return jsonschema.Draft202012Validator(json.loads(text))


def schema_name(artifact: str) -> str:
    """map/2025-01-01.json uses the `map` schema, zones.geojson uses `zones_geojson`."""
    folder, _, file = artifact.rpartition("/")
    return folder or file.removesuffix(".json").replace(".", "_")


def write(name: str, data) -> None:
    """Validate against the artifact's schema, then save. An invalid artifact stops the build."""
    validator(schema_name(name)).validate(data)
    path = WEB_DATA / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False), encoding="utf-8")


def write_many(files) -> None:
    """Write (name, data) pairs in parallel: validating large arrays is slow, pure-Python work."""
    joblib.Parallel(n_jobs=4)(joblib.delayed(write)(name, data) for name, data in files)


# --- one builder per artifact ----------------------------------------------------------------------

def zones_artifacts(fc: dict) -> None:
    lookup = ingest.load_zone_lookup().set_index("LocationID")
    mean = np.zeros(N_ZONES)
    mean[fc["active"]] = fc["zone_mean"]
    write("zones.json", [
        {
            "id": i, "name": lookup.Zone[i], "borough": lookup.Borough[i],
            "mean": number(mean[i - 1], 2), "modelled": bool((fc["active"] == i - 1).any()),
        }
        for i in range(1, N_ZONES + 1)
    ])
    shapes = ingest.load_zone_shapes()
    # Shared borders are simplified together, so neighbours stay aligned.
    shapes["geometry"] = shapely.coverage_simplify(shapes.geometry.to_numpy(), 250)
    shapes = shapes.to_crs(4326)
    write("zones.geojson", {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"id": str(i)},
                "geometry": json.loads(shapely.to_geojson(shapely.set_precision(g, 1e-4))),
            }
            for i, g in zip(shapes.LocationID, shapes.geometry)
        ],
    })


def map_artifacts(fc: dict):
    dates = pd.date_range(f"{config.YEAR}-01-01", periods=365)
    predicted = {}
    for h, r in fc["horizons"].items():
        # November-December comes from the frozen test model, earlier months from the backtest.
        year = r["backtest"].copy()
        predicted[h] = forecast.full_year(fc["active"], fc["test_hours"], r["point"], year)
    test_start = split.SPLITS["test"][0]
    for d, date in enumerate(dates):
        block = slice(d * 24, d * 24 + 24)
        has_forecast = np.isfinite(predicted[1][:, block]).any()
        yield f"map/{date:%Y-%m-%d}.json", {
            "date": f"{date:%Y-%m-%d}",
            "source": ("test" if d * 24 >= test_start else "backtest") if has_forecast else None,
            "actual": clean(fc["y"][:, block].T, 0),
            # Tenths of a trip: "3" is shorter than "0.3", and most zone-hours are below one trip.
            **{f"h{h}": clean(10 * p[:, block].T, 0) if has_forecast else None for h, p in predicted.items()},
        }


def series_artifacts(fc: dict):
    start, end = split.SPLITS["test"]
    hours = fc["test_hours"] - start
    wide = lambda a: forecast.full_year(np.arange(len(a)), hours, a, np.full((len(a), end - start), np.nan, np.float32))
    naive = wide(fc["naive"])
    bands = {h: {k: wide(r[k]) for k in ("point", "low", "high")} for h, r in fc["horizons"].items()}
    for i, zone in enumerate(fc["active"]):
        yield f"series/{zone + 1}.json", {
            "zone": int(zone + 1),
            "start": "2025-11-01T00:00",
            "actual": clean(fc["y"][zone, start:end], 0),
            "naive": clean(naive[i], 0),
            **{
                f"h{h}": {
                    "point": forecast_numbers(b["point"][i]),
                    # Trips are whole numbers, so the band is widened to whole trips.
                    "low": clean(np.floor(b["low"][i]), 0),
                    "high": clean(np.ceil(b["high"][i]), 0),
                }
                for h, b in bands.items()
            },
        }


def anomalies_artifact(sc: dict) -> dict:
    months = sc["months"]
    reason = np.stack([m["reason"] for m in months])
    by_hour = sum(m["reason_by_hour"] for m in months)
    lookup = ingest.load_zone_lookup().set_index("LocationID")
    trips, iqr, new = (sum(m[k] for m in months).astype(float) for k in ("zone_trips", "zone_iqr", "zone_flagged"))
    points = pd.concat([m["scatter"].assign(month=m["month"]) for m in months])
    plotted = points[(points.miles.between(0, 60)) & (points.minutes.between(0, 200)) & (points.fare.between(-60, 250))]
    rate = lambda n, zones: number(100 * n[zones].sum() / trips[zones].sum(), 1)
    everything = np.arange(266)
    files = [str(ingest.month_path(m)) for m in MONTHS]
    miles, fare = ingest.connect().execute("SELECT max(trip_distance), max(fare_amount) FROM read_parquet(?)", [files]).fetchone()
    return {
        "reasons": REASONS,
        "class_of_reason": CLASS_OF_REASON.tolist(),
        "total_records": int(reason.sum()),
        "by_reason": reason.sum(axis=0).tolist(),
        "by_month": reason.tolist(),
        "by_hour": by_hour.T.tolist(),
        "scatter": {
            "miles": clean(plotted.miles, 2), "minutes": clean(plotted.minutes, 1), "fare": clean(plotted.fare, 2),
            "reason": plotted.reason.tolist(), "month": plotted.month.tolist(), "zone": plotted.pu.tolist(),
            "not_shown": len(points) - len(plotted),
        },
        "largest": {"miles": number(miles, 0), "fare": number(fare, 0)},
        "detector_benchmark": clean(sc["benchmark"]),
        "zone_flag_rates": [
            {"zone": name, "old_rule_pct": rate(iqr, ids), "new_detector_pct": rate(new, ids)}
            for name, ids in [
                ("JFK Airport", [132]), ("LaGuardia Airport", [138]),
                ("Midtown Center", [161]), ("Upper East Side South", [237]), ("All zones", everything),
            ]
        ],
        "meter_formula": clean(dict(zip(("base", "per_mile", "per_minute"), sc["meter"])), 2),
        "fare_check": clean(stats.fare_check(months)),
        "zones": {str(z): lookup.Zone[z] for z in sorted(set(plotted.pu))},
    }


def benchmark_artifact(fc: dict) -> dict:
    test_h, active, tiers = fc["test_hours"], fc["active"], fc["tiers"]
    y, naive = fc["y"][active][:, test_h], fc["naive"]
    day = test_h // 24
    dates = pd.date_range(f"{config.YEAR}-01-01", periods=365)
    borough = ingest.load_zone_lookup().set_index("LocationID").Borough.loc[active + 1].to_numpy()
    airports = np.isin(active + 1, [1, 132, 138])
    point = {f"h{h}": r["point"] for h, r in fc["horizons"].items()}

    def scored(zones=slice(None), hours=slice(None)):
        pick = lambda a: a[zones][:, hours]
        return {"naive": evaluate.metrics(pick(y), pick(naive))} | {
            k: evaluate.metrics(pick(y), pick(p)) for k, p in point.items()
        }

    arms = {"naive": naive} | fc["arms"]
    rng = lambda: np.random.default_rng(SEED)
    holiday = np.isin(day, np.flatnonzero(dates.isin(pd.DatetimeIndex(FEDERAL_HOLIDAYS))))
    on = lambda stamp: day == dates.get_loc(stamp)
    segments = [("Demand tier", k, m, slice(None)) for k, m in tiers.items()]
    segments += [("Area", b, (borough == b) & ~airports, slice(None)) for b in ("Manhattan", "Queens", "Brooklyn", "Bronx")]
    segments += [("Area", "Airports", airports, slice(None))]
    segments += [
        ("Days", "Ordinary days", slice(None), ~holiday), ("Days", "Federal holidays", slice(None), holiday),
        ("Days", "Thanksgiving", slice(None), on("2025-11-27")), ("Days", "Christmas Day", slice(None), on("2025-12-25")),
    ]

    intervals = {}
    for h, r in fc["horizons"].items():
        inside, raw_inside = (y >= r["low"]) & (y <= r["high"]), (y >= r["raw_low"]) & (y <= r["raw_high"])
        intervals[f"h{h}"] = {
            "target_pct": 80,
            "coverage_pct": 100 * inside.mean(),
            "uncalibrated_pct": 100 * raw_inside.mean(),
            "mean_width": (r["high"] - r["low"]).mean(),
            "by_tier": {k: 100 * inside[m].mean() for k, m in tiers.items()},
            "holidays_pct": 100 * inside[:, holiday].mean(),
        }
    return clean({
        "zones": len(active),
        "hours": len(test_h),
        "arms": {a: evaluate.metrics(y, p) for a, p in arms.items()},
        "arms_vs_all_records": {a: evaluate.metrics(fc["raw_target"], p) for a, p in arms.items()},
        "differences": {
            "raw_vs_naive": evaluate.bootstrap_difference(y, naive, fc["arms"]["raw"], day, rng()),
            "strict_vs_raw": evaluate.bootstrap_difference(y, fc["arms"]["raw"], fc["arms"]["strict"], day, rng()),
            "count_aware_vs_raw": evaluate.bootstrap_difference(y, fc["arms"]["raw"], fc["arms"]["count_aware"], day, rng()),
        },
        "horizons": scored(),
        "segments": [{"group": g, "name": n, **scored(z, h)} for g, n, z, h in segments],
        "intervals": intervals,
        "unserved_pct": {k: evaluate.unserved_share(y, p) for k, p in ({"naive": naive} | point).items()},
        "search": [{"params": t["params"], "rounds": t["rounds"], "tuning_rmse": t["score"]} for t in fc["search"]],
    })


def error_heatmap_artifact(fc: dict) -> dict:
    test_h, active = fc["test_hours"], fc["active"]
    y = fc["y"][active][:, test_h]
    borough = ingest.load_zone_lookup().set_index("LocationID").Borough.loc[active + 1].to_numpy()
    airports = np.isin(active + 1, [1, 132, 138])
    groups = {
        "All zones": np.ones(len(active), bool), "Manhattan": borough == "Manhattan",
        "Airports": airports, "Other zones": (borough != "Manhattan") & ~airports,
    }
    weekday = grid.timestamps()[test_h].dayofweek.to_numpy()
    cell = weekday * 24 + test_h % 24
    total = lambda a: np.bincount(cell, weights=a.sum(axis=0).astype(float), minlength=168)
    out = {}
    for h, r in fc["horizons"].items():
        error = r["point"] - y
        out[f"h{h}"] = {
            name: {
                "bias_pct": clean((100 * total(error[m]) / total(y[m])).reshape(7, 24), 1),
                "wape": clean((100 * total(np.abs(error[m])) / total(y[m])).reshape(7, 24), 1),
            }
            for name, m in groups.items()
        }
    return {"weekdays": WEEKDAYS, "horizons": out}


def attribution_artifact(fc: dict) -> dict:
    shap, names = fc["shap"], fc["shap"]["features"]
    size = np.abs(shap["contributions"])
    order = np.argsort(-size.mean(axis=0))
    zone = shap["cells"] // len(fc["test_hours"])
    by_zone = {
        str(z + 1): clean(size[zone == i][:, order[:10]].mean(axis=0)) for i, z in enumerate(fc["active"]) if (zone == i).any()
    }
    value_rank = pd.DataFrame(shap["values"]).corrwith(pd.DataFrame(shap["contributions"]), method="spearman")
    return {
        "global": [
            {"feature": names[i], "label": FEATURE_LABELS[names[i]], "importance": number(size[:, i].mean(), 4),
             "direction": number(value_rank[i], 2)}
            for i in order
        ],
        "by_zone_features": [names[i] for i in order[:10]],
        "by_zone": by_zone,
        "local": [
            {
                "label": label, "zone": e["zone"], "time": e["time"], "actual": number(e["actual"], 0),
                "predicted": number(e["predicted"], 1), "base": number(np.exp(e["base"]), 2),
                "contributions": [
                    {"label": FEATURE_LABELS[names[i]], "value": number(e["values"][i], 2),
                     "factor": number(np.exp(e["contributions"][i]), 3)}
                    for i in np.argsort(-np.abs(e["contributions"]))[:8]
                ],
            }
            for label, e in fc["explain"].items()
        ],
        "group_ablation": clean(fc["group_ablation"]),
    }


def backtest_artifact(fc: dict) -> dict:
    y, active, test_h = fc["y"], fc["active"], fc["test_hours"]
    out = {}
    for h, r in fc["horizons"].items():
        rows = []
        for month in forecast.BACKTEST_MONTHS:
            hours = split.month_hours(month)
            actual = y[np.ix_(active, hours)]
            in_test = np.isin(test_h, hours)
            rows.append({
                "month": month,
                "naive": evaluate.metrics(actual, y[np.ix_(active, hours - 168)]),
                "retrained": evaluate.metrics(actual, r["backtest"][np.ix_(active, hours)]),
                "frozen": evaluate.metrics(actual, r["point"][:, in_test]) if in_test.any() else None,
            })
        out[f"h{h}"] = clean(rows)
    return out


def manifest_artifact(fc: dict) -> dict:
    def sha256(path) -> str:
        with path.open("rb") as f:
            return hashlib.file_digest(f, "sha256").hexdigest()

    commit = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=config.ROOT, capture_output=True, text=True)
    label = lambda h: f"{grid.timestamps()[h]:%Y-%m-%d %H:%M}"
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "code_commit": commit.stdout.strip() or None,
        "seed": SEED,
        "device": fc["device"],
        "python": platform.python_version(),
        "packages": {p: version(p) for p in ("duckdb", "numpy", "pandas", "scikit-learn", "xgboost")},
        "splits": {k: [label(a), label(b - 1)] for k, (a, b) in split.SPLITS.items()},
        "excluded_hours": [label(h) for h in fc["excluded_hours"]],
        "params": clean(fc["search"][0]["params"]),
        "rounds": {f"h{h}": r["rounds"] for h, r in fc["horizons"].items()},
        "inputs": {ingest.month_path(m).name: sha256(ingest.month_path(m)) for m in MONTHS},
    }


def run(sc: dict, fc: dict, ex: dict) -> float:
    """Write every artifact and return the total size in MB."""
    if WEB_DATA.exists():
        shutil.rmtree(WEB_DATA)
    quality = pd.read_csv(config.PROCESSED / "quality_by_month.csv")
    y = grid.demand(sc["counts"], forecast.TARGET)
    zones_artifacts(fc)
    write_many(map_artifacts(fc))
    write_many(series_artifacts(fc))
    write("anomalies.json", anomalies_artifact(sc))
    write("benchmark.json", benchmark_artifact(fc))
    write("error_heatmap.json", error_heatmap_artifact(fc))
    write("attribution.json", attribution_artifact(fc))
    write("backtest.json", backtest_artifact(fc))
    write("eda.json", clean({
        **stats.demand_patterns(y, sc["counts"], quality),
        "total_records": sum(int(m["reason"].sum()) for m in sc["months"]),
        "distributions": stats.histogram_summary(sc["months"]),
        "tests": [t | {"p_holm": p_label(t["p_holm"]), "p": p_label(t["p"])} for t in stats.hypothesis_tests(y)],
    }))
    write("year.json", clean(ex["year"], 0))
    write("economy.json", clean(ex["economy"], 2))
    write("rhythms.json", clean(ex["rhythms"], 3))
    write("flows.json", clean(ex["flows"], 1))
    write("diagnostics.json", clean(ex["diagnostics"], 1))
    behaviour = ex["behaviour"]
    write("behaviour.json", {
        "learning": clean(behaviour["learning"], 2),
        "pdp": [
            {"feature": f, "label": FEATURE_LABELS[f], "x": clean(d["x"], 2), "lines": clean(d["lines"], 0)}
            for f, d in behaviour["pdp"].items()
        ],
        "whatif": clean(behaviour["whatif"], 2),
        "beeswarm": [
            {"label": FEATURE_LABELS[b["feature"]], "effect": clean(b["effect"], 3), "value_rank": clean(b["value_rank"], 2)}
            for b in behaviour["beeswarm"]
        ],
    })
    write("manifest.json", manifest_artifact(fc))
    return sum(p.stat().st_size for p in WEB_DATA.rglob("*") if p.is_file()) / 1e6
