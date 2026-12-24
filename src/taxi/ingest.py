"""Download and cache the TLC source files, and open DuckDB with a memory cap."""

import zipfile
from pathlib import Path

import duckdb
import geopandas as gpd
import pandas as pd
import requests

from taxi.config import INTERIM, MONTHS, RAW, YEAR

BASE_URL = "https://d37ci6vzurychx.cloudfront.net"
TIMEOUT_SECONDS = 120


def month_path(month: int) -> Path:
    if month not in MONTHS:
        raise ValueError(f"month must be 1-12, got {month}")
    return RAW / f"yellow_tripdata_{YEAR}-{month:02d}.parquet"


def download(url: str, dest: Path) -> Path:
    """Download once. A partial download never lands on the final path."""
    if dest.exists():
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    partial = dest.with_suffix(dest.suffix + ".part")
    with requests.get(url, timeout=TIMEOUT_SECONDS, stream=True) as response:
        response.raise_for_status()
        with partial.open("wb") as f:
            for chunk in response.iter_content(1 << 20):
                f.write(chunk)
    if partial.stat().st_size == 0:
        partial.unlink()
        raise RuntimeError(f"downloaded file is empty: {url}")
    partial.replace(dest)
    return dest


def download_all() -> list[Path]:
    paths = [download(f"{BASE_URL}/trip-data/{month_path(m).name}", month_path(m)) for m in MONTHS]
    download(f"{BASE_URL}/misc/taxi_zone_lookup.csv", RAW / "taxi_zone_lookup.csv")
    download(f"{BASE_URL}/misc/taxi_zones.zip", RAW / "taxi_zones.zip")
    return paths


def load_zone_lookup() -> pd.DataFrame:
    # "N/A" is a real label in this file, not a missing value.
    return pd.read_csv(RAW / "taxi_zone_lookup.csv", keep_default_na=False)


def load_zone_shapes() -> gpd.GeoDataFrame:
    """Zone polygons in the source projection (EPSG:2263, feet), sorted by LocationID."""
    extract_dir = RAW / "taxi_zones"
    if not extract_dir.exists():
        with zipfile.ZipFile(RAW / "taxi_zones.zip") as zf:
            zf.extractall(extract_dir)
    shapefile = next(extract_dir.rglob("*.shp"), None)
    if shapefile is None:
        raise RuntimeError(f"no .shp file under {extract_dir}")
    return gpd.read_file(shapefile).sort_values("LocationID", ignore_index=True)


def connect(memory: str = "3GB", threads: int = 8) -> duckdb.DuckDBPyConnection:
    """DuckDB that spills to disk instead of exceeding `memory`."""
    spill = INTERIM / "duckdb_tmp"
    spill.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect(
        config={
            "memory_limit": memory,
            "threads": threads,
            "temp_directory": str(spill),
            "max_temp_directory_size": "2GB",
        }
    )
    con.execute("SET enable_progress_bar = false")
    return con
