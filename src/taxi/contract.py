"""Data contract for the raw monthly files. A violation stops the pipeline."""

from pathlib import Path

import pandas as pd

from taxi.config import YEAR, sql

INTEGER = {"INTEGER", "BIGINT"}
SCHEMA = {
    "VendorID": INTEGER,
    "tpep_pickup_datetime": {"TIMESTAMP"},
    "tpep_dropoff_datetime": {"TIMESTAMP"},
    "passenger_count": INTEGER | {"DOUBLE"},
    "trip_distance": {"DOUBLE"},
    "PULocationID": INTEGER,
    "DOLocationID": INTEGER,
    "payment_type": INTEGER,
    "fare_amount": {"DOUBLE"},
    "total_amount": {"DOUBLE"},
}
MAX_OUTSIDE_MONTH = 0.001


class ContractError(ValueError):
    """The raw data does not match what the pipeline was built for."""


def check_month(con, path: Path, month: int) -> dict:
    """Validate one file and return its quality profile. Raises ContractError listing every problem."""
    source = path.as_posix()
    actual = {
        name: dtype
        for name, dtype, *_ in con.execute(f"DESCRIBE SELECT * FROM read_parquet('{source}')").fetchall()
    }
    problems = [f"missing column {c}" for c in SCHEMA if c not in actual]
    problems += [
        f"column {c} is {actual[c]}, expected {' or '.join(sorted(types))}"
        for c, types in SCHEMA.items()
        if c in actual and actual[c] not in types
    ]
    if problems:  # the profile query needs these columns
        raise ContractError(f"{path.name}: " + "; ".join(problems))

    profile = con.execute(sql("quality").format(source=source, year=YEAR, month=month)).df()
    row = {k: int(v) for k, v in profile.iloc[0].items()}
    if row["n_rows"] == 0:
        raise ContractError(f"{path.name}: file has no rows")
    if row["null_critical"]:
        problems.append(f"{row['null_critical']} rows with nulls in critical columns")
    if row["unknown_zone_id"]:
        problems.append(f"{row['unknown_zone_id']} rows with a LocationID outside 1-265")
    if row["outside_month"] > MAX_OUTSIDE_MONTH * row["n_rows"]:
        problems.append(f"{row['outside_month']} pickups outside {YEAR}-{month:02d}")
    if problems:
        raise ContractError(f"{path.name}: " + "; ".join(problems))
    return {"month": month, **row}


def check_all(con, paths: dict[int, Path]) -> pd.DataFrame:
    return pd.DataFrame([check_month(con, path, month) for month, path in paths.items()])
