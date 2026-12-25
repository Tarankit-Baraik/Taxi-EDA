import numpy as np
import pytest

from taxi import evaluate, forecast, stats


def test_metrics_on_known_values():
    m = evaluate.metrics(np.array([[0.0, 10.0]]), np.array([[0.0, 6.0]]))
    assert m["rmse"] == pytest.approx(np.sqrt(8))
    assert m["mae"] == 2
    assert m["wape"] == 40
    assert m["bias_pct"] == -40
    assert m["smape"] == pytest.approx(100 * (2 * 4 / 16) / 2)


def test_smape_counts_a_correct_zero_as_no_error():
    assert evaluate.smape(np.zeros(4), np.full(4, 0.2)) == 0


def test_bootstrap_finds_a_real_difference_and_ignores_a_tie():
    rng = np.random.default_rng(0)
    y = rng.poisson(20, (5, 240)).astype(float)
    day = np.arange(240) // 24
    noisy, better = y + rng.normal(0, 6, y.shape), y + rng.normal(0, 2, y.shape)
    gain = evaluate.bootstrap_difference(y, noisy, better, day, np.random.default_rng(1), n=300)
    assert gain["rmse"]["high"] < 0
    tie = evaluate.bootstrap_difference(y, noisy, noisy, day, np.random.default_rng(1), n=300)
    assert tie["mae"] == {"diff": 0, "low": 0, "high": 0}


def test_poisson_miss_matches_a_simulation():
    rng = np.random.default_rng(0)
    rate = np.array([0.3, 2.5, 40.0])
    simulated = np.abs(rng.poisson(rate, (200_000, 3)) - rate).mean(axis=0)
    assert evaluate.poisson_miss(rate) == pytest.approx(simulated, rel=0.01)


def test_perfect_placement_serves_everyone():
    y = np.array([[4.0, 0.0], [6.0, 5.0]])
    assert evaluate.unserved_share(y, y) == pytest.approx(0)
    assert evaluate.unserved_share(y, y[::-1]) > 0


def test_conformal_offsets_reach_the_target_coverage():
    rng = np.random.default_rng(0)
    y = rng.normal(100, 10, (4, 1000))
    tiers = {"a": np.array([True, True, False, False]), "b": np.array([False, False, True, True])}
    low, high = np.full_like(y, 99.0), np.full_like(y, 101.0)  # far too narrow
    offsets = forecast.conformal_offsets(y, low, high, tiers, level=0.8)
    lo, hi = forecast.apply_offsets(low, high, tiers, offsets)
    assert ((y >= lo) & (y <= hi)).mean() == pytest.approx(0.8, abs=0.01)


def test_holm_matches_a_hand_worked_example():
    assert stats.holm([0.01, 0.04, 0.03]) == pytest.approx([0.03, 0.06, 0.06])


def test_r_squared_from_sums_matches_a_direct_fit():
    rng = np.random.default_rng(0)
    miles, minutes = rng.uniform(1, 10, 500), rng.uniform(5, 40, 500)
    fare = 3 + 2.5 * miles + rng.normal(0, 1, 500)
    from taxi.score import moments

    direct = np.corrcoef(miles, fare)[0, 1] ** 2
    assert stats.r_squared(moments(miles, minutes, fare), [0, 1]) == pytest.approx(direct)


def test_gini_of_equal_zones_is_zero():
    assert stats.gini(np.full(10, 3)) == pytest.approx(0)
