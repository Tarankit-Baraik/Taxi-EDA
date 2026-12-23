import numpy as np
import pandas as pd
import pytest

from taxi import config, features, grid, split

Z = 6


@pytest.fixture(scope="module")
def demand():
    return np.random.default_rng(1).poisson(8, size=(Z, config.N_HOURS)).astype(np.float32)


def build(y, horizon, fit_until=2000):
    touches = np.eye(Z, k=1, dtype=np.float32) + np.eye(Z, k=-1, dtype=np.float32)
    zones = {k: np.arange(Z) for k in ("zone_x", "zone_y", "is_manhattan", "is_airport")}
    return features.build(y, horizon, touches, zones, fit_until)


@pytest.mark.parametrize("horizon", features.HORIZONS)
@pytest.mark.parametrize("now", [5000, config.DST_HOURS[0], config.DST_HOURS[1]])
def test_features_never_see_data_from_the_forecast_origin_onward(demand, horizon, now):
    changed = demand.copy()
    changed[:, now:] += 1000
    before, names = build(demand, horizon, fit_until=1000)
    after, _ = build(changed, horizon, fit_until=1000)
    # A forecast for hour s may use data up to s - horizon, so s < now + horizon must not change.
    np.testing.assert_array_equal(before[:, : now + horizon], after[:, : now + horizon])
    latest = names.index(f"lag_{horizon}h")
    if now not in config.DST_HOURS:  # and the check can fail: the next hour does change
        assert (before[:, now + horizon, latest] != after[:, now + horizon, latest]).all()


def test_24h_model_uses_no_lag_shorter_than_a_day():
    assert min(features.LAGS[24]) == 24


def test_spec_lags_are_present(demand):
    _, names = build(demand, 1)
    assert {"lag_1h", "lag_2h", "lag_24h", "lag_168h"} <= set(names)
    assert {f"roll_{w}_{s}" for w in ("3h", "24h", "7d") for s in ("mean", "std")} <= set(names)
    assert {"hour_sin", "dow_cos", "month_sin", "is_holiday", "is_weekend"} <= set(names)


@pytest.mark.parametrize("window, lag", [(3, 1), (24, 1), (168, 24)])
def test_rolling_matches_pandas(demand, window, lag):
    mean, std = features.rolling(demand, window, lag)
    expected = pd.DataFrame(demand.T.astype(float)).shift(lag).rolling(window)
    np.testing.assert_allclose(mean.T, expected.mean(), rtol=1e-4)
    np.testing.assert_allclose(std.T, expected.std(ddof=0), atol=1e-3)


def test_splits_are_chronological_and_do_not_overlap():
    bounds = [split.SPLITS[s] for s in ("train", "tune", "calibrate", "test")]
    for (_, end), (start, _) in zip(bounds, bounds[1:]):
        assert end == start
    t = grid.timestamps()
    assert t[split.SPLITS["train"][1] - 1] == pd.Timestamp("2025-09-30 23:00")
    assert t[split.SPLITS["test"][0]] == pd.Timestamp("2025-11-01 00:00")
    assert split.SPLITS["test"][1] == config.N_HOURS


def test_clock_change_hours_are_never_fitted_or_scored():
    used = np.concatenate([split.split_hours(s) for s in split.SPLITS])
    assert not set(config.DST_HOURS) & set(used.tolist())
    t = grid.timestamps()
    assert [str(t[h]) for h in config.DST_HOURS] == ["2025-03-09 02:00:00", "2025-11-02 01:00:00"]


def test_months_cover_the_year_once():
    hours = np.concatenate([split.month_hours(m) for m in config.MONTHS])
    assert len(hours) == len(set(hours)) == config.N_HOURS - len(config.DST_HOURS)


def test_grid_is_complete_and_conserves_trips():
    counts = np.zeros((3, config.N_ZONES, config.N_HOURS), dtype=np.int32)
    counts[0, 160, 10], counts[1, 160, 10], counts[2, 0, 0] = 5, 2, 1
    frame = grid.to_frame(counts)
    assert len(frame) == config.N_ZONES * 8760
    assert not frame.duplicated(["PULocationID", "hourly_timestamp"]).any()
    assert frame[["valid", "corrupt", "non_trip"]].to_numpy().sum() == 8
    row = frame[(frame.PULocationID == 161) & (frame.hourly_timestamp == "2025-01-01 10:00")].iloc[0]
    assert (row.valid, row.corrupt, row.non_trip) == (5, 2, 0)
    assert [grid.demand(counts, a).sum() for a in ("raw", "strict", "count_aware")] == [8, 5, 7]
