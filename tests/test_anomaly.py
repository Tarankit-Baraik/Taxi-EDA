import numpy as np
import pandas as pd
import pytest

from taxi import anomaly
from taxi.anomaly import CLASS_OF_REASON, CORRUPT, NON_TRIP, REASONS, VALID

RULE_CASES = {
    "valid": {},
    "no_movement": {"trip_distance": 0.0, "tpep_dropoff_datetime": "2025-03-03 10:00:10"},
    "missing_duration": {"tpep_dropoff_datetime": "2025-03-03 10:00:00"},
    "missing_distance": {"trip_distance": 0.0},
    "gps_jump": {"trip_distance": 5000.0},
    "impossible_speed": {"trip_distance": 60.0},
    "meter_left_on": {"tpep_dropoff_datetime": "2025-03-03 20:00:00"},
    "negative_fare": {"fare_amount": -4.0, "payment_type": 0, "PULocationID": 50},
    "extreme_fare": {"fare_amount": 9000.0},
}


def rules(con, path):
    codes = con.execute(f"SELECT rule FROM ({anomaly.trips_query(path)}) ORDER BY row_id").fetchall()
    return [REASONS[c] for (c,) in codes]


def test_physical_rules(con, write_month):
    assert rules(con, write_month(*RULE_CASES.values())) == list(RULE_CASES)


def test_refund_removes_the_copy_and_keeps_the_original(con, write_month):
    path = write_month({}, {"fare_amount": -14.0, "total_amount": -20.0})
    assert rules(con, path) == ["valid", "refund_twin"]


def test_only_refunds_and_no_movement_leave_the_demand_count():
    non_trips = {r for r, c in zip(REASONS, CLASS_OF_REASON) if c == NON_TRIP}
    assert non_trips == {"refund_twin", "no_movement"}
    assert CLASS_OF_REASON[0] == VALID
    assert (CLASS_OF_REASON[3:] == CORRUPT).all()


@pytest.fixture(scope="module")
def trips():
    """Two routes: a short metered one and a long airport one with a flat $70 fare."""
    rng = np.random.default_rng(0)
    n = 4000
    airport = np.arange(n) % 10 == 0
    miles = np.where(airport, 17.0, 2.0) * rng.lognormal(0, 0.08, n)
    minutes = np.where(airport, 50.0, 12.0) * rng.lognormal(0, 0.2, n)
    return pd.DataFrame(
        {
            "pu": np.where(airport, 132, 161),
            "dz": np.where(airport, 161, 237),
            "payment_type": 1,
            "miles": miles,
            "minutes": minutes,
            "fare": np.where(airport, 70.0, 3.2 + 2.6 * miles + 0.43 * minutes),
        }
    )


@pytest.fixture(scope="module")
def detector(trips):
    miles = np.zeros((266, 266))
    miles[132, 161], miles[161, 237] = 13.0, 1.5
    return anomaly.fit_detector(trips, miles)


def classify(detector, **trip):
    base = {"pu": 161, "dz": 237, "payment_type": 1, "miles": 2.0, "minutes": 12.0, "fare": 13.6, "rule": 0}
    row = {k: np.array([v]) for k, v in (base | trip).items()}
    return REASONS[detector.classify(row)[0][0]]


def test_typical_trips_are_valid(detector):
    assert classify(detector) == "valid"


def test_long_airport_trip_is_not_an_anomaly(detector):
    assert classify(detector, pu=132, dz=161, miles=17.0, minutes=50.0, fare=70.0) == "valid"


def test_tampered_fare_gps_jump_and_stuck_clock_are_flagged(detector):
    assert classify(detector, fare=40.0) == "meter_mismatch"
    assert classify(detector, miles=11.0, payment_type=0) == "route_distance"
    assert classify(detector, minutes=150.0, payment_type=0) == "route_time"


def test_flex_fare_is_not_judged_against_the_meter(detector):
    assert classify(detector, fare=40.0, payment_type=0) == "valid"


def test_physical_rule_wins_over_the_forest(detector):
    assert classify(detector, miles=5000.0, rule=REASONS.index("gps_jump")) == "gps_jump"


def test_detector_finds_injected_anomalies_without_flagging_airport_trips(detector, trips):
    # With two tidy routes the IQR rule also finds every injected case, but it flags the airport.
    rows = {r["method"]: r for r in anomaly.benchmark_detectors(detector, trips, anomaly.iqr_bounds(trips))}
    new, old = rows["Rules + meter check + Isolation Forest"], rows["Citywide IQR (original notebooks)"]
    assert new["recall"] >= old["recall"]
    assert new["precision"] > old["precision"]
