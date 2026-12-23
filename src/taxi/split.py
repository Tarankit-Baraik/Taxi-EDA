"""Chronological split of 2025. Hours are positions in the 8,760-hour grid."""

import numpy as np

from taxi.config import DST_HOURS, N_HOURS, hour_index

WARMUP = 168  # the first week has no weekly lag
SPLITS = {
    "train": (WARMUP, hour_index("2025-10-01")),
    "tune": (hour_index("2025-10-01"), hour_index("2025-10-16")),  # early stopping, parameter search
    "calibrate": (hour_index("2025-10-16"), hour_index("2025-11-01")),  # prediction intervals only
    "test": (hour_index("2025-11-01"), N_HOURS),
}


def hours(start: int, stop: int) -> np.ndarray:
    """Usable hours in [start, stop). Clock-change hours are left out of fitting and scoring."""
    h = np.arange(start, stop)
    return h[~np.isin(h, DST_HOURS)]


def split_hours(name: str) -> np.ndarray:
    return hours(*SPLITS[name])


def month_hours(month: int) -> np.ndarray:
    end = N_HOURS if month == 12 else hour_index(f"2025-{month + 1:02d}-01")
    return hours(hour_index(f"2025-{month:02d}-01"), end)
