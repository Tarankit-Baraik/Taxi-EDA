"""A tiny synthetic month, so tests need no TLC data."""

import duckdb
import pandas as pd
import pytest

GOOD = {
    "VendorID": 2,
    "tpep_pickup_datetime": "2025-03-03 10:00:00",
    "tpep_dropoff_datetime": "2025-03-03 10:15:00",
    "passenger_count": 1,
    "trip_distance": 2.0,
    "PULocationID": 161,
    "DOLocationID": 237,
    "payment_type": 1,
    "fare_amount": 14.0,
    "total_amount": 20.0,
}


def month_frame(*changes: dict) -> pd.DataFrame:
    df = pd.DataFrame([GOOD | c for c in changes])
    for c in ("tpep_pickup_datetime", "tpep_dropoff_datetime"):
        df[c] = pd.to_datetime(df[c]).astype("datetime64[us]")
    return df


@pytest.fixture
def con():
    with duckdb.connect() as c:
        yield c


@pytest.fixture
def write_month(tmp_path):
    def write(*changes: dict, drop=(), **columns):
        path = tmp_path / "month.parquet"
        month_frame(*changes).assign(**columns).drop(columns=list(drop)).to_parquet(path, index=False)
        return path

    return write
