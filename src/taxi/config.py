"""Paths, calendar constants and thresholds shared by every stage."""

from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"
INTERIM = ROOT / "data" / "interim"
PROCESSED = ROOT / "data" / "processed"
WEB_DATA = ROOT / "web" / "public" / "data"
SCHEMAS = ROOT / "schemas"
SQL = Path(__file__).parent / "sql"

YEAR = 2025
MONTHS = range(1, 13)
N_ZONES = 263  # LocationIDs 1-263 have polygons; 264 and 265 are "Unknown" and "Outside of NYC"
START = np.datetime64("2025-01-01T00", "h")
N_HOURS = 365 * 24
SEED = 42

# TLC timestamps are local wall-clock time: one hour never happens and one happens twice.
DST_HOURS = tuple(
    int((np.datetime64(t, "h") - START).astype(int)) for t in ("2025-03-09T02", "2025-11-02T01")
)

FEDERAL_HOLIDAYS = {
    "2025-01-01": "New Year's Day",
    "2025-01-20": "Martin Luther King Jr. Day",
    "2025-02-17": "Presidents' Day",
    "2025-05-26": "Memorial Day",
    "2025-06-19": "Juneteenth",
    "2025-07-04": "Independence Day",
    "2025-09-01": "Labor Day",
    "2025-10-13": "Columbus Day",
    "2025-11-11": "Veterans Day",
    "2025-11-27": "Thanksgiving",
    "2025-12-25": "Christmas Day",
}

# Physical limits for a yellow taxi trip.
MAX_MPH = 80
MAX_MILES = 100
MAX_MINUTES = 240
MAX_FARE = 500


def hour_index(timestamp: str) -> int:
    """Position of a local timestamp in the 8,760-hour grid."""
    return int((np.datetime64(timestamp, "h") - START).astype(int))


def sql(name: str) -> str:
    return (SQL / f"{name}.sql").read_text(encoding="utf-8")
