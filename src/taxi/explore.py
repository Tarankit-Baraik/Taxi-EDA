"""Extra views for the dashboard: the year by day, zone rhythms, trip flows and model behaviour.

Nothing here feeds the forecasts. The 1-hour model is refitted only to answer "what if" questions,
and the refit must reproduce the scored predictions or the stage stops.
"""

import numpy as np
import pandas as pd
import xgboost as xgb
from sklearn.cluster import KMeans
from sklearn.decomposition import PCA
from sklearn.linear_model import PoissonRegressor
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import FunctionTransformer, StandardScaler

from taxi import anomaly, config, evaluate, features, forecast, grid, ingest, split, train
from taxi.config import FEDERAL_HOLIDAYS, MONTHS, N_HOURS, N_ZONES, SEED, hour_index

# Hour ranges are half-open and may wrap past midnight.
PERIODS = {"All day": (0, 24), "Morning, 6 to 10 am": (6, 10), "Evening, 4 to 8 pm": (16, 20), "Night, 10 pm to 4 am": (22, 4)}
TOP_ROUTES = 120
RHYTHM_MIN_PER_HOUR = 2  # quieter zones have no readable daily shape
JFK, MIDTOWN = 132, (161, 162, 163, 164, 230)
# Lines of a receipt, from the raw columns. Vendor 1 repeats the congestion and airport charges inside "extra".
RECEIPT = {
    "Fare": "fare_amount", "Tip": "tip_amount", "Congestion charges": "congestion_surcharge + cbd_congestion_fee",
    "Rush hour and night extras": "extra - CASE WHEN VendorID = 1 THEN congestion_surcharge + cbd_congestion_fee + Airport_fee ELSE 0 END",
    "Improvement surcharge": "improvement_surcharge",
    "Tolls": "tolls_amount", "State tax": "mta_tax", "Airport fee": "Airport_fee",
}
MOMENTS = [
    # Title, what was on in the city that day, zone, hour. Pickups and the usual level are computed.
    ("The busiest hour of the year", "A Thursday evening in May. No other hour of 2025 had more pickups citywide.", 237, "2025-05-08T18"),
    ("World leaders empty Midtown", "The UN General Assembly debate opened that morning, and street closures ring its headquarters.", 161, "2025-09-23T18"),
    ("A trade show doubles Hudson Yards", "Last day of the NRF retail show at the Javits Center.", 246, "2025-01-14T17"),
    ("Everyone flies home at once", "Sunday after Thanksgiving, at LaGuardia.", 138, "2025-11-30T20"),
    ("The East Village at 1 am", "A Saturday night in December, when most of the city sleeps.", 79, "2025-12-14T01"),
    ("The quietest day", "Christmas Day on the Upper East Side.", 237, "2025-12-25T12"),
]
WHATIF_ZONES = [161, 237, 230, 186, 79, 132, 138, 74]
WHATIF_DAYS = {"Wednesday": "2025-11-19", "Saturday": "2025-11-22"}
WHATIF_FACTORS = [0.5, 0.75, 1, 1.25, 1.5]
PDP_FEATURES = ["lag_1h", "same_hour_4wk_mean", "lag_168h", "city_vs_last_week"]
ROUNDS_SHOWN = [1, 3, 10, 20, 35, 50, 75, 100, 150, 250, 400, 700, 1000]


def usual(y: np.ndarray, hour: int) -> np.ndarray:
    """Median of the same weekday and hour in the four weeks before and after."""
    around = [hour + 168 * k for k in range(-4, 5) if k and 0 <= hour + 168 * k < y.shape[1]]
    return np.median(y[:, around], axis=1)


def holiday_change(pickups: np.ndarray) -> dict[str, float]:
    """Each holiday against the median of the same weekday in the four weeks before and after, in percent."""
    at = {date: hour_index(f"{date}T00") // 24 for date in FEDERAL_HOLIDAYS}
    around = lambda d: [d + 7 * k for k in range(-4, 5) if 0 <= d + 7 * k < 365 and d + 7 * k not in at.values()]
    return {date: 100 * (pickups[d] / np.median(pickups[around(d)]) - 1) for date, d in at.items()}


def year(y: np.ndarray) -> dict:
    by_day = y.sum(axis=0).reshape(365, 24)
    month = pd.date_range(f"{config.YEAR}-01-01", periods=365).month.to_numpy()
    moments = []
    for title, context, zone, stamp in MOMENTS:
        h = hour_index(stamp)
        moments.append({
            "title": title, "context": context, "zone": zone, "time": stamp,
            "pickups": y[zone - 1, h], "usual": usual(y, h)[zone - 1],
            "city": y[:, h].sum(), "city_usual": usual(y.sum(axis=0, keepdims=True), h)[0],
        })
    return {
        "start": f"{config.YEAR}-01-01",
        "pickups": by_day.sum(axis=1),
        "hour_by_month": np.stack([by_day[month == m].mean(axis=0) for m in MONTHS]),
        "holidays": FEDERAL_HOLIDAYS,
        "holiday_change": holiday_change(by_day.sum(axis=1)),
        "moments": moments,
    }


def rhythms(y: np.ndarray) -> dict:
    """Group zones by the shape of their average week, whatever their size."""
    t = grid.timestamps()
    cell = t.dayofweek.to_numpy() * 24 + t.hour.to_numpy()
    week = np.stack([y[:, cell == c].mean(axis=1) for c in range(168)], axis=1)
    keep = np.flatnonzero(week.mean(axis=1) >= RHYTHM_MIN_PER_HOUR)
    share = week[keep] / week[keep].sum(axis=1, keepdims=True)
    shape = np.sqrt(share)  # Hellinger distance: compares shares without letting peaks dominate
    label = KMeans(4, n_init=20, random_state=SEED).fit_predict(shape)
    pca = PCA(2, random_state=SEED).fit(shape)
    xy = pca.transform(shape)

    # Name each group by what sets it apart, so the names survive a change in cluster numbering.
    profile = np.stack([share[label == g].mean(axis=0).reshape(7, 24) for g in range(4)])
    night = profile[:, :, [22, 23, 0, 1, 2, 3]].sum(axis=(1, 2))
    morning, weekend = profile[:, :5, 6:10].sum(axis=(1, 2)), profile[:, 5:].sum(axis=(1, 2))
    left = [0, 1, 2, 3]
    names = {}
    for name, score in (("Nightlife", night), ("Morning commute", morning), ("Business day", -weekend)):
        names[name] = max(left, key=lambda g: score[g])
        left.remove(names[name])
    names["Evenings and arrivals"] = left[0]
    volume = week[keep].sum(axis=1)
    order = list(names.values())
    # How much of the variation a fixed timetable explains: every zone at its average, then per weekday and hour too.
    left_over = lambda guess: 100 * (1 - ((y - guess) ** 2).sum() / ((y - y.mean()) ** 2).sum())
    return {
        "timetable_pct": {"zone": left_over(y.mean(axis=1, keepdims=True)), "zone_and_hour": left_over(week[:, cell])},
        "explained_pct": 100 * pca.explained_variance_ratio_,
        "groups": [
            {
                "name": name, "zones": (label == g).sum(), "pickup_share": 100 * volume[label == g].sum() / week.sum(),
                "weekday": 100 * profile[g, :5].sum(axis=0) / profile[g, :5].sum(),
                "weekend": 100 * profile[g, 5:].sum(axis=0) / profile[g, 5:].sum(),
            }
            for name, g in names.items()
        ],
        "zones": [
            {"id": z + 1, "group": order.index(g), "x": x, "y": v, "peak": int(share[i].reshape(7, 24)[:5].sum(axis=0).argmax())}
            for i, (z, g, (x, v)) in enumerate(zip(keep, label, xy))
        ],
    }


def flows() -> dict:
    """Trips per day between zones, for real pickups with a known destination."""
    con = ingest.connect()
    parts = [
        con.execute(
            # Rules 1 and 2 are the "not a trip" class, see trips.sql.
            f"""SELECT pu, dz, hour_idx % 24 AS hour, count(*) AS n, count(*) FILTER (payment_type = {anomaly.FLEX_FARE}) AS app
                FROM ({anomaly.trips_query(ingest.month_path(m))})
                WHERE rule NOT IN (1, 2) AND pu <= {N_ZONES} AND dz <= {N_ZONES} GROUP BY ALL"""
        ).fetchnumpy()
        for m in MONTHS
    ]
    con.close()
    trips = np.zeros((N_ZONES, N_ZONES, 24))
    for p in parts:
        np.add.at(trips, (p["pu"] - 1, p["dz"] - 1, p["hour"]), p["n"])
    trips /= 365
    by_hour = lambda k: sum(np.bincount(p["hour"], p[k], 24) for p in parts)
    out, balance = {}, {}
    for name, (a, b) in PERIODS.items():
        hours = np.arange(a, b) if a < b else np.r_[a:24, 0:b]
        od = trips[:, :, hours].sum(axis=2)
        between = od * (1 - np.eye(N_ZONES))
        top = np.argsort(-between, axis=None)[:TOP_ROUTES]
        out[name] = [[int(i // N_ZONES + 1), int(i % N_ZONES + 1), between.flat[i]] for i in top]
        balance[name] = od.sum(axis=0) - od.sum(axis=1)  # cabs that arrive with a rider minus cabs that leave with one
    od = trips.sum(axis=2)
    busy = np.flatnonzero(od.sum(axis=1) >= 24)
    return {
        "periods": out,
        "same_zone_pct": 100 * np.trace(od) / od.sum(),
        "balance": balance,
        "app_pct": {"month": [100 * p["app"].sum() / p["n"].sum() for p in parts], "hour": 100 * by_hour("app") / by_hour("n")},
        "from_zone": {str(z + 1): [[int(d + 1), od[z, d]] for d in np.argsort(-od[z])[:10]] for z in busy},
    }


def economy() -> dict:
    """Street speed, meter income and the average bill, from trips that pass the physical limits."""
    con = ingest.connect()
    con.execute(f"""CREATE VIEW trips AS SELECT *, epoch(tpep_dropoff_datetime - tpep_pickup_datetime) / 60 AS minutes,
        hour(tpep_pickup_datetime) AS hour, isodow(tpep_pickup_datetime) > 5 AS weekend
        FROM read_parquet({[ingest.month_path(m).as_posix() for m in MONTHS]})
        WHERE year(tpep_pickup_datetime) = {config.YEAR} AND minutes BETWEEN 1 AND {config.MAX_MINUTES}
          AND trip_distance BETWEEN 0.1 AND {config.MAX_MILES} AND fare_amount BETWEEN 1 AND {config.MAX_FARE}
          AND trip_distance / (minutes / 60) <= {config.MAX_MPH}""")
    column = lambda query: con.execute(query).fetchnumpy()
    hours = column("""SELECT hour, 60 * sum(fare_amount) / sum(minutes) AS fare,
        60 * sum(trip_distance) FILTER (NOT weekend) / sum(minutes) FILTER (NOT weekend) AS weekday,
        60 * sum(trip_distance) FILTER (weekend) / sum(minutes) FILTER (weekend) AS weekend FROM trips GROUP BY hour ORDER BY hour""")
    airport = column(f"""SELECT hour, median(minutes) AS minutes FROM trips
        WHERE PULocationID = {JFK} AND DOLocationID IN {MIDTOWN} AND NOT weekend GROUP BY hour ORDER BY hour""")
    # Tips are recorded for cards only, so the bill is that of a ride paid by card.
    lines = ", ".join(f"avg({sql}) AS '{name}'" for name, sql in RECEIPT.items())
    bill = column(f"SELECT {lines}, avg(total_amount) AS total, avg(trip_distance) AS miles, avg(minutes) AS minutes FROM trips WHERE payment_type = 1")
    zone_fee = column("SELECT 100 * avg((cbd_congestion_fee > 0)::INT) AS pct FROM trips")
    con.close()
    return {
        "mph": {"weekday": hours["weekday"], "weekend": hours["weekend"]},
        "fare_per_hour": hours["fare"],
        "jfk_to_midtown_minutes": airport["minutes"],
        "receipt": {"lines": [[name, bill[name][0]] for name in RECEIPT], **{k: bill[k][0] for k in ("total", "miles", "minutes")}},
        "congestion_fee_pct": zone_fee["pct"][0],
    }


def rivals(fc: dict, panel: train.Panel) -> dict:
    """Simpler forecasts for the same test hours, and the miss that no forecast can avoid."""
    test_h, tiers, active = fc["test_hours"], fc["tiers"], fc["active"]
    y, model = fc["y"][active][:, test_h].astype(float), fc["horizons"][1]["point"].astype(float)
    clean = features.smooth_clock_change(fc["y"][active].astype(np.float32))
    ago = lambda k: clean[:, test_h - k]
    weeks, weeks_before = (np.mean([ago(168 * k + shift) for k in range(1, 5)], axis=0) for shift in (0, 1))

    # The same clues in one weighted sum. Counts go in as logs, because the model works on the log scale.
    counts = [i for i, n in enumerate(panel.features()) if n.startswith(("lag", "same", "roll", "neigh", "city_latest", "zone_mean"))]
    def logs(rows):
        rows = np.nan_to_num(rows)
        rows[:, counts] = np.log1p(rows[:, counts])
        return rows
    train_h = split.split_hours("train")[::3]  # every third hour gives the same score and a third of the wait
    linear = make_pipeline(FunctionTransformer(logs), StandardScaler(), PoissonRegressor(alpha=1e-4, max_iter=300))
    linear.fit(panel.rows(train_h), panel.target(train_h))

    guesses = {
        "Same hour last week": fc["naive"],
        "Same hour yesterday": ago(24),
        "Average of four weeks": weeks,
        "The hour before": ago(1),
        "Linear model, same clues": linear.predict(panel.rows(test_h)).reshape(y.shape),
        "Four weeks, scaled to the last hour": weeks * np.clip((ago(1) + 1) / (weeks_before + 1), 0.2, 5),
        "This model": model,
    }
    luck, miss, day = evaluate.poisson_miss(model), np.abs(model - y), test_h // 24
    part = lambda a, zones=slice(None): 100 * a[zones].sum() / y[zones].sum()
    daily = lambda p: [100 * np.abs(p - y)[:, day == d].sum() / y[:, day == d].sum() for d in np.unique(day)]
    return {
        "rivals": [{"name": name, "wape": part(np.abs(p - y))} for name, p in guesses.items()],
        "luck": {
            "all": part(luck),
            "tiers": [{"name": k, "zones": m.sum(), "miss": part(miss, m), "luck": part(luck, m)} for k, m in tiers.items()],
        },
        "days": {"start": f"{config.YEAR}-11-01", "h1": daily(model), "naive": daily(fc["naive"])},
    }


def diagnostics(fc: dict) -> dict:
    y, busy = fc["y"][fc["active"]][:, fc["test_hours"]], fc["tiers"]["Busy (50+ per hour)"]
    methods = {"naive": fc["naive"], "h24": fc["horizons"][24]["point"], "h1": fc["horizons"][1]["point"]}
    within = np.r_[0:21, 25:105:5]
    calibration = {}
    for h in ("h1", "h24"):
        p, actual = methods[h].ravel(), y.ravel()
        used = p >= 1
        bins = np.array_split(np.argsort(np.where(used, p, -1))[(~used).sum():], 20)
        calibration[h] = [[p[b].mean(), actual[b].mean()] for b in bins]
    rng = np.random.default_rng(SEED)
    sample = rng.choice(np.flatnonzero((np.repeat(busy[:, None], y.shape[1], 1)).ravel()), 900, replace=False)
    point, low, high = (fc["horizons"][1][k].ravel()[sample] for k in ("point", "low", "high"))
    actual = y.ravel()[sample]
    return {
        "within": within,
        "ecdf": {k: [100 * (np.abs(p[busy] - y[busy]) <= w).mean() for w in within] for k, p in methods.items()},
        "calibration": calibration,
        "residuals": {"predicted": point, "error": point - actual, "inside": ((actual >= low) & (actual <= high)).astype(int)},
    }


def clues(counts: np.ndarray, active: np.ndarray) -> train.Panel:
    """The inputs of the 1-hour model."""
    geometry = grid.zone_geometry()
    d = grid.demand(counts, forecast.TARGET)
    X, names = features.build(d, 1, geometry["touches"], features.zone_attributes(geometry["xy"]), split.SPLITS["train"][1])
    return train.Panel(X[active], d[active], names).without(forecast.EXCLUDED)


def model_behaviour(panel: train.Panel, fc: dict, log=print) -> dict:
    """Refit the 1-hour model, then ask it questions its scored forecasts cannot answer."""
    train_h, tune_h, test_h = (split.split_hours(s) for s in ("train", "tune", "test"))
    active, names = fc["active"], panel.names
    model, _ = train.fit(panel, train_h, train.POINT | fc["search"][0]["params"], rounds=fc["horizons"][1]["rounds"])
    drift = np.abs(train.predict(model, panel, test_h) - fc["horizons"][1]["point"])
    if drift.mean() > 0.05:
        raise RuntimeError(f"refit differs from the scored model by {drift.mean():.3f} trips on average")
    log(f"  refit matches the scored model within {drift.mean():.4f} trips on average")

    cols = panel.features()
    at = {n: i for i, n in enumerate(cols)}
    predict = lambda rows, **kw: model.predict(xgb.DMatrix(rows), **kw)

    rng = np.random.default_rng(SEED)
    some = np.sort(rng.choice(train_h, 400, replace=False))
    rounds = [*ROUNDS_SHOWN, fc["horizons"][1]["rounds"]]
    curve = {
        name: [forecast.rmse(panel.target(hours), predict(panel.rows(hours), iteration_range=(0, k))) for k in rounds]
        for name, hours in (("train", some), ("tune", tune_h))
    }

    # Individual curves: move one input of a real busy zone-hour, hold the rest.
    busy = np.flatnonzero(fc["tiers"]["Busy (50+ per hour)"])
    rows = panel.X[rng.choice(busy, 24), rng.choice(test_h, 24)][:, panel.columns]
    pdp = {}
    for f in PDP_FEATURES:
        lo, hi = np.nanquantile(panel.X[busy][:, test_h][..., names.index(f)], [0.02, 0.98])
        x = np.linspace(lo, hi, 21)
        moved = np.repeat(rows, len(x), axis=0)
        moved[:, at[f]] = np.tile(x, len(rows))
        pdp[f] = {"x": x, "lines": predict(moved).reshape(len(rows), -1)}

    # What if: scale the last hour, scale the past weeks at this hour, and switch the holiday flag.
    grid_rows = []
    for zone in WHATIF_ZONES:
        z = int(np.flatnonzero(active == zone - 1)[0])
        for day in WHATIF_DAYS.values():
            base = panel.X[z, hour_index(f"{day}T00") : hour_index(f"{day}T00") + 24][:, panel.columns]
            for holiday in (0, 1):
                for recent in WHATIF_FACTORS:
                    for habit in WHATIF_FACTORS:
                        r = base.copy()
                        r[:, at["is_holiday"]] = holiday
                        # The 3-hour average contains the last hour, so it moves with it.
                        r[:, at["roll_3h_mean"]] += (recent - 1) * r[:, at["lag_1h"]] / 3
                        r[:, at["lag_1h"]] *= recent
                        for name in ("lag_168h", "lag_336h", "same_hour_4wk_mean"):
                            r[:, at[name]] *= habit
                        grid_rows.append(r)
    answers = predict(np.concatenate(grid_rows)).reshape(len(WHATIF_ZONES), len(WHATIF_DAYS), 2, 5, 5, 24)

    shap, order = fc["shap"], np.argsort(-np.abs(fc["shap"]["contributions"]).mean(axis=0))[:8]
    pick = np.sort(rng.choice(len(shap["cells"]), 260, replace=False))
    rank = pd.DataFrame(shap["values"][:, order]).rank(pct=True).to_numpy()
    return {
        "learning": {"rounds": rounds, **curve},
        "pdp": pdp,
        "whatif": {"zones": WHATIF_ZONES, "days": list(WHATIF_DAYS), "factors": WHATIF_FACTORS, "pickups": answers.round()},
        "beeswarm": [
            {"feature": cols[i], "effect": shap["contributions"][pick, i], "value_rank": rank[pick, k]}
            for k, i in enumerate(order)
        ],
    }


def run(counts: np.ndarray, fc: dict) -> dict:
    y, panel = fc["y"], clues(counts, fc["active"])
    return {
        "year": year(y), "rhythms": rhythms(y), "flows": flows(), "economy": economy(),
        "diagnostics": diagnostics(fc) | rivals(fc, panel), "behaviour": model_behaviour(panel, fc),
    }
