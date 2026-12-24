"""The complete (zone, hour) demand grid and the zone geometry it relies on."""

import numpy as np
import pandas as pd

from taxi import config, ingest
from taxi.anomaly import CORRUPT, NON_TRIP, VALID

# Which trip classes count as a pickup in each version of the data.
ARMS = {
    "raw": (VALID, CORRUPT, NON_TRIP),  # every record
    "strict": (VALID,),  # drop everything flagged
    "count_aware": (VALID, CORRUPT),  # keep real pickups whose attributes are unreliable
}


def timestamps() -> pd.DatetimeIndex:
    return pd.date_range(f"{config.YEAR}-01-01", periods=config.N_HOURS, freq="h")


def demand(counts: np.ndarray, arm: str) -> np.ndarray:
    """Pickups per zone and hour, shape (263, 8760). Zone-hours without trips are 0."""
    return counts[list(ARMS[arm])].sum(axis=0).astype(np.float32)


def to_frame(counts: np.ndarray) -> pd.DataFrame:
    """Long table with one row for every zone and hour of the year."""
    n_zones, n_hours = counts.shape[1:]
    return pd.DataFrame(
        {
            "PULocationID": np.repeat(np.arange(1, n_zones + 1, dtype=np.int16), n_hours),
            "hourly_timestamp": np.tile(timestamps().to_numpy(), n_zones),
            "valid": counts[VALID].ravel(),
            "corrupt": counts[CORRUPT].ravel(),
            "non_trip": counts[NON_TRIP].ravel(),
            "clock_change": np.tile(np.isin(np.arange(n_hours), config.DST_HOURS), n_zones),
        }
    )


def zone_geometry() -> dict[str, np.ndarray]:
    """Centroids (miles), centroid distances by LocationID, and which zones touch."""
    shapes = ingest.load_zone_shapes()
    if shapes.LocationID.tolist() != list(range(1, config.N_ZONES + 1)):
        raise RuntimeError("zone shapefile must hold LocationIDs 1-263 exactly once")
    centroid = shapes.geometry.centroid
    xy = np.column_stack([centroid.x, centroid.y]) / 5280
    by_id = np.full((266, 2), np.nan)
    by_id[1 : config.N_ZONES + 1] = xy
    distance = np.hypot(*(by_id[:, None] - by_id[None]).transpose(2, 0, 1))

    touches = np.zeros((config.N_ZONES, config.N_ZONES), dtype=np.float32)
    # 100 ft of slack: neighbouring polygons in this file do not always share an exact edge.
    left, right = shapes.sindex.query(shapes.geometry, predicate="dwithin", distance=100)
    touches[left, right] = 1
    np.fill_diagonal(touches, 0)
    return {"xy": xy, "centroid_miles": distance, "touches": touches}
