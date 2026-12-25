"""Checks on the JSON files the dashboard ships. They run on the committed files, without raw data."""

import json
from functools import cache

import numpy as np
import pytest

from taxi.config import WEB_DATA
from taxi.export import MAX_TOTAL_MB, schema_name, validator

pytestmark = pytest.mark.skipif(not (WEB_DATA / "manifest.json").exists(), reason="run the pipeline first")
FIRST_LOAD = [
    "zones.json", "zones.geojson", "benchmark.json", "eda.json", "anomalies.json", "attribution.json",
    "backtest.json", "error_heatmap.json", "manifest.json", "map/2025-11-19.json", "series/161.json",
    "year.json", "rhythms.json", "flows.json", "economy.json", "diagnostics.json", "behaviour.json",
]


@cache
def read(name: str):
    return json.loads((WEB_DATA / name).read_text(encoding="utf-8"))


@pytest.mark.parametrize("name", FIRST_LOAD)
def test_schema(name):
    validator(schema_name(name)).validate(read(name))


# The pipeline validates every file as it writes it. Here all files get a fast shape check and a
# sample gets the full schema, which is slow on arrays this large.
def test_every_map_day_is_complete():
    files = sorted(p.name for p in (WEB_DATA / "map").glob("*.json"))
    assert len(files) == 365
    sources = []
    for i, f in enumerate(files):
        day = json.loads((WEB_DATA / "map" / f).read_text())
        if i % 40 == 0:
            validator("map").validate(day)
        assert day["date"] == f.removesuffix(".json")
        for key in ("actual", "h1", "h24"):
            assert day[key] is None or np.array(day[key]).shape == (24, 263)
        sources.append(day["source"])
    # Jan-Mar has no honest forecast; Apr-Oct is backtest; Nov-Dec is the test set.
    assert (sources[:90], sources[90:304], sources[304:]) == ([None] * 90, ["backtest"] * 214, ["test"] * 61)


def test_every_modelled_zone_has_a_series():
    modelled = {z["id"] for z in read("zones.json") if z["modelled"]}
    files = {int(p.stem) for p in (WEB_DATA / "series").glob("*.json")}
    assert files == modelled
    for i, z in enumerate(sorted(files)):
        series = json.loads((WEB_DATA / "series" / f"{z}.json").read_text())
        if i % 40 == 0:
            validator("series").validate(series)
        assert series["zone"] == z
        assert {len(series["actual"]), *(len(v) for h in ("h1", "h24") for v in series[h].values())} == {61 * 24}


@pytest.mark.parametrize("horizon", ["h1", "h24"])
def test_files_agree_with_each_other(horizon):
    series, zone = read("series/161.json"), 160
    day = read("map/2025-11-19.json")
    at = slice(18 * 24, 19 * 24)
    assert [row[zone] for row in day["actual"]] == series["actual"][at]
    assert [row[zone] / 10 for row in day[horizon]] == pytest.approx(series[horizon]["point"][at], abs=0.51)
    low, high = (np.array(series[horizon][k], dtype=float) for k in ("low", "high"))
    assert np.nanmin(high - low) >= 0


def test_benchmark_can_be_recomputed_from_the_series_files():
    """Independent check of the headline: rebuild MAE and RMSE from what the charts show."""
    errors = []
    for path in (WEB_DATA / "series").glob("*.json"):
        s = json.loads(path.read_text())
        errors.append(np.array(s["h1"]["point"], dtype=float) - np.array(s["actual"], dtype=float))
    e = np.array(errors)
    reported = read("benchmark.json")["horizons"]["h1"]
    # The files round forecasts, hence the tolerance.
    assert np.nanmean(np.abs(e)) == pytest.approx(reported["mae"], rel=0.01)
    assert np.sqrt(np.nanmean(e**2)) == pytest.approx(reported["rmse"], rel=0.01)


def test_pickups_are_conserved():
    total = sum(sum(map(sum, json.loads(p.read_text())["actual"])) for p in (WEB_DATA / "map").glob("*.json"))
    assert total == read("eda.json")["total_pickups"]


def test_extra_views_agree_with_the_scored_results():
    year = read("year.json")
    assert sum(year["pickups"]) == read("eda.json")["total_pickups"]
    for m in year["moments"]:
        date, hour = m["time"].split("T")
        actual = read(f"map/{date}.json")["actual"][int(hour)]
        assert (actual[m["zone"] - 1], sum(actual)) == (m["pickups"], m["city"])
    behaviour, answers = read("behaviour.json"), read("behaviour.json")["whatif"]
    # With nothing changed, the what-if answer is the published forecast.
    day = read("map/2025-11-19.json")["h1"]
    zone = answers["zones"].index(161)
    assert answers["pickups"][zone][0][0][2][2] == pytest.approx([row[160] / 10 for row in day], abs=0.51)
    diagnostics, scores = read("diagnostics.json"), read("benchmark.json")["horizons"]
    assert [diagnostics["rivals"][i]["wape"] for i in (0, -1)] == pytest.approx([scores[k]["wape"] for k in ("naive", "h1")], abs=0.06)
    # Every trip leaves one zone and arrives in another, so gains and losses cancel out.
    assert all(abs(sum(net)) < 20 for net in read("flows.json")["balance"].values())
    receipt = read("economy.json")["receipt"]
    assert sum(amount for _, amount in receipt["lines"]) == pytest.approx(receipt["total"], abs=0.1)
    assert behaviour["learning"]["tune"][-1] == pytest.approx(read("benchmark.json")["search"][0]["tuning_rmse"], rel=0.01)


def test_size_budget():
    total = sum(p.stat().st_size for p in WEB_DATA.rglob("*") if p.is_file())
    assert total < MAX_TOTAL_MB * 1e6
    assert sum((WEB_DATA / f).stat().st_size for f in FIRST_LOAD) < 1e6
