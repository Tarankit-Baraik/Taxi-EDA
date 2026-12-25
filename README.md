<a href="https://nyc-taxi-demand.vercel.app"><img src="docs/readme/banner.webp" width="100%" alt="Taxi. Where will New York need a taxi next? A 3-D map of New York's taxi zones at the busiest hour of 2025, Thursday, May 8, 6 pm. The taller a zone stands, the more pickups it has. Manhattan and the two airports tower over the rest."></a>

<div align="center">

# NYC Taxi Demand

**Hourly taxi forecasts for 259 New York zones, built from 48.7 million trip records.**<br>One hour ahead, they miss half as many trips as repeating last week does.

<a href="https://nyc-taxi-demand.vercel.app"><img src="docs/readme/button.webp" width="264" alt="Open the live dashboard"></a>

[Watch](#watch)   •   [Dashboard](#the-dashboard)   •   [Results](#results)   •   [How it works](#how-it-works)   •   [Run it](#run-it)   •   [Docs](#docs)

</div>

<img src="docs/readme/strip-mon.svg" width="100%" alt="">

## Watch

<!--
  PROMO VIDEO: the space is reserved here.
  1. On github.com, open any issue or this file's editor and drag the MP4 (under 10 MB) into the text box.
  2. Copy the https://github.com/user-attachments/assets/... address it gives you.
  3. Replace the <a>...</a> line below with that address, alone on its line, with a blank line above and below.
  4. Delete docs/readme/promo.webp and the "promo" part of docs/readme/build.mjs.
-->

<a href="https://nyc-taxi-demand.vercel.app"><img src="docs/readme/promo.webp" width="100%" alt="The promo video stops here soon. Until then, take the live dashboard for a ride."></a>

<img src="docs/readme/strip-tue.svg" width="100%" alt="">

## The problem

New York keeps a weekly rhythm, so last week is a strong guess for this one. Three things break it.

<table>
<tr>
<td width="33%" align="center" valign="top"><br>
<h3><img src="docs/readme/icons/holiday.svg" width="44" alt=""><br>Habit fails on holidays</h3>
On Christmas Day, repeating last week misses by 162% of trips. The one-hour forecast misses by 28%.
<br><br></td>
<td width="33%" align="center" valign="top"><br>
<h3><img src="docs/readme/icons/broken.svg" width="44" alt=""><br>One record in nine looks broken</h3>
Most of them are real rides with a bad distance or fare. Delete the record and the rider disappears too.
<br><br></td>
<td width="33%" align="center" valign="top"><br>
<h3><img src="docs/readme/icons/empty.svg" width="44" alt=""><br>Most of the map is quiet</h3>
Ten zones hold 34% of all pickups, while 39% of zone-hours have none at all.
<br><br></td>
</tr>
</table>

<img src="docs/readme/strip-wed.svg" width="100%" alt="">

## The dashboard

<a href="https://nyc-taxi-demand.vercel.app"><picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/preview-still.webp">
  <img src="docs/readme/preview.webp" width="100%" alt="The dashboard plays Thursday, May 8, 2025 hour by hour. Zones rise and fall with their pickups, up to 13,778 across the city at 6 pm.">
</picture></a>

<div align="center"><sub>Thursday, May 8, hour by hour. At 6 pm it reaches 13,778 pickups, the most in any hour of 2025.</sub></div>

<br>

<table>
<tr>
<td width="33%" align="center" valign="top"><br>
<h3><a href="https://nyc-taxi-demand.vercel.app"><img src="docs/readme/icons/map.svg" width="44" alt=""></a><br><a href="https://nyc-taxi-demand.vercel.app">Map</a></h3>
Replay any hour of 2025. Switch between pickups, the forecast and its error.
<br><br></td>
<td width="33%" align="center" valign="top"><br>
<h3><a href="https://nyc-taxi-demand.vercel.app/patterns/"><img src="docs/readme/icons/patterns.svg" width="44" alt=""></a><br><a href="https://nyc-taxi-demand.vercel.app/patterns/">Patterns</a></h3>
See when and where the city rides, which routes are strongest and what holidays change.
<br><br></td>
<td width="33%" align="center" valign="top"><br>
<h3><a href="https://nyc-taxi-demand.vercel.app/records/"><img src="docs/readme/icons/records.svg" width="44" alt=""></a><br><a href="https://nyc-taxi-demand.vercel.app/records/">Records</a></h3>
Follow twelve checks that find refunds, lost distances and fares that don't match the meter.
<br><br></td>
</tr>
<tr>
<td width="33%" align="center" valign="top"><br>
<h3><a href="https://nyc-taxi-demand.vercel.app/model/"><img src="docs/readme/icons/model.svg" width="44" alt=""></a><br><a href="https://nyc-taxi-demand.vercel.app/model/">Model</a></h3>
Rewrite the last hour or make it a holiday, and watch the forecast change its mind.
<br><br></td>
<td width="33%" align="center" valign="top"><br>
<h3><a href="https://nyc-taxi-demand.vercel.app/forecast/"><img src="docs/readme/icons/forecast.svg" width="44" alt=""></a><br><a href="https://nyc-taxi-demand.vercel.app/forecast/">Forecast</a></h3>
Follow one zone through two unseen months, with an 80% range around every hour.
<br><br></td>
<td width="33%" align="center" valign="top"><br>
<h3><a href="https://nyc-taxi-demand.vercel.app/method/"><img src="docs/readme/icons/method.svg" width="44" alt=""></a><br><a href="https://nyc-taxi-demand.vercel.app/method/">Method</a></h3>
Take the road from raw receipts to the map, with every known blind spot on the way.
<br><br></td>
</tr>
</table>

<table>
<tr>
<td width="50%" align="center" valign="top"><b>Christmas leaves a gap in the skyline</b><br><br>
<a href="https://nyc-taxi-demand.vercel.app/#year"><img src="docs/readme/shot-year.webp" width="100%" alt="The year as a skyline: every day of 2025 is a building, as tall as its pickups. July 4, Thanksgiving and Christmas stand low."></a></td>
<td width="50%" align="center" valign="top"><b>The forecast notices Thanksgiving, last week can't</b><br><br>
<a href="https://nyc-taxi-demand.vercel.app/forecast/#explorer"><img src="docs/readme/shot-forecast.webp" width="100%" alt="Midtown Center from November 24 to 30. The forecast follows the real pickups down on Thanksgiving, while last week's value stays far too high."></a></td>
</tr>
<tr>
<td width="50%" align="center" valign="top"><b>Thursday at 6 pm is the peak of the week</b><br><br>
<a href="https://nyc-taxi-demand.vercel.app/patterns/#week"><img src="docs/readme/shot-patterns.webp" width="100%" alt="Heatmap of average pickups by weekday and hour. Thursday at 6 pm is the busiest, with 10,610."></a></td>
<td width="50%" align="center" valign="top"><b>The strongest routes are short hops</b><br><br>
<a href="https://nyc-taxi-demand.vercel.app/patterns/#routes"><img src="docs/readme/shot-routes.webp" width="100%" alt="Map of the strongest routes as arcs, most of them on the Upper East Side and in Midtown, next to a list of trips a day."></a></td>
</tr>
</table>

<img src="docs/readme/strip-thu.svg" width="100%" alt="">

## Results

The scores come from November and December 2025. The model never trained on those months, and no setting was chosen from them.

<img src="docs/readme/results.webp" width="100%" alt="Trips missed, lower is better. One hour ahead: this model 15.8%, best simple rival 19.2%, same hour last week 30.9%, a perfect forecast 9.9%. One day ahead: this model 20.6%, four-week average 26.5%, same hour last week 30.9%. Demand forecast error in trips: only non-trips removed 9.91, raw records 10.06, all flagged records removed 11.77. Fare model, average miss: clean trips $2.80, raw records $9.76.">

**Cleaning is not always good.** For demand, strict cleaning deletes real pickups and raises the error by 17%. For fares, it cuts the average miss from $9.76 to $2.80.

<details>
<summary><b>All the numbers</b></summary>

<br>

| Forecast | RMSE | MAE | WAPE | sMAPE | Bias |
|---|---:|---:|---:|---:|---:|
| Same hour last week | 22.84 | 6.78 | 30.9% | 63.4% | +4.5% |
| 24 hours ahead | 13.98 | 4.53 | 20.6% | 53.0% | +1.7% |
| **1 hour ahead** | **9.91** | **3.46** | **15.8%** | **49.9%** | **+0.5%** |

WAPE is the share of trips missed. sMAPE looks harsh because a small miss on an empty zone counts as a total failure.

| Trips missed (WAPE) | Same hour last week | 24 hours ahead | 1 hour ahead |
|---|---:|---:|---:|
| Busy zones, 50+ pickups an hour | 27.0% | 17.3% | **12.4%** |
| Medium zones, 5 to 50 | 40.1% | 27.8% | **23.0%** |
| Quiet zones, under 5 | 84.6% | 67.3% | **63.2%** |
| Ordinary days | 29.2% | 19.9% | **15.5%** |
| Thanksgiving | 99.7% | 49.3% | **26.2%** |
| Christmas Day | 161.7% | 58.9% | **27.7%** |

| Demand model trained on | RMSE | Change against raw data (95% interval) |
|---|---:|---:|
| Raw records | 10.06 | |
| All 10.8% flagged records removed | 11.77 | +1.70 (+1.29 to +2.12) |
| **Only records that are not trips removed** | **9.91** | −0.16 (−0.24 to −0.08) |

- **Light cleaning is close to neutral.** Its small gain disappears when forecasts are scored against raw counts.
- **Stable over time.** In a monthly rolling backtest from April to December, WAPE stays between 14.4% and 16.3%.
- **The range is honest, not perfect.** The 80% range covers 79% of test hours, but 75.6% on federal holidays.
- **There is a floor.** Riders arrive at random, so even a perfect forecast would miss about 9.9% of trips.

Results by borough, all rivals and caveats are in the [model card](docs/MODEL_CARD.md). The raw values are in [`web/public/data/`](web/public/data).

</details>

## What it corrected

The project began as six notebooks. Rebuilding them overturned three of their conclusions:

| The first version said | The corrected answer |
|---|---|
| Distance explains 1.1% of fare variance | **86%.** A few impossible records, such as a 397,994-mile trip, broke the first fit |
| Demand rose 7.6% from November to December | **It fell 0.4%.** The old rules deleted app-booked trips stored with negative fares |
| Over 90% of airport trips are anomalies | **About 3% at JFK.** Long trips are normal there, so each one is now compared with its own route |

<img src="docs/readme/strip-fri.svg" width="100%" alt="">

## How it works

```mermaid
flowchart LR
  A["TLC trip records<br/>48.7M rows, 12 files"] --> B["Data contract<br/>and 12 checks"] --> C[("Demand grid<br/>263 zones × 8,760 hours")]
  C --> D["27 inputs known<br/>before the hour"] --> E["XGBoost<br/>1 and 24 hours ahead"] --> F["Validated JSON,<br/>static dashboard"]
  %% Invisible node: keeps the last box clear of the zoom buttons GitHub draws on diagrams.
  F ~~~ G["zoom"]
  classDef key fill:#ffdf00,stroke:#b57800,color:#000000
  class E,F key
  style G fill:transparent,stroke:transparent,color:transparent
```

<table>
<tr><th>Layer</th><th>Built with</th><th>Role</th></tr>
<tr>
<td><b>Data</b></td>
<td nowrap><img src="https://cdn.simpleicons.org/duckdb/C48600" width="20" align="absmiddle" alt="">&nbsp;DuckDB<br><img src="https://cdn.simpleicons.org/pandas/C48600" width="20" align="absmiddle" alt="">&nbsp;pandas</td>
<td>Streams the raw files, so they never have to fit in memory. A missing column or unknown zone stops the run</td>
</tr>
<tr>
<td><b>Detection</b></td>
<td nowrap><img src="https://cdn.simpleicons.org/scikitlearn/C48600" width="20" align="absmiddle" alt="">&nbsp;scikit-learn</td>
<td>Physical rules, a meter check and an Isolation Forest that compares each trip with its own route</td>
</tr>
<tr>
<td><b>Forecast</b></td>
<td nowrap><img src="docs/readme/icons/model.svg" width="20" align="absmiddle" alt="">&nbsp;XGBoost</td>
<td>Poisson trees for counts, and quantile models calibrated to an 80% range</td>
</tr>
<tr>
<td><b>Web</b></td>
<td nowrap><img src="https://cdn.simpleicons.org/typescript/C48600" width="20" align="absmiddle" alt="">&nbsp;TypeScript&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br><img src="https://cdn.simpleicons.org/apacheecharts/C48600" width="20" align="absmiddle" alt="">&nbsp;ECharts<br><img src="https://cdn.simpleicons.org/vite/C48600" width="20" align="absmiddle" alt="">&nbsp;Vite</td>
<td>The 3-D city is plain canvas. No framework and no server</td>
</tr>
<tr>
<td><b>Delivery</b></td>
<td nowrap><img src="https://cdn.simpleicons.org/githubactions/C48600" width="20" align="absmiddle" alt="">&nbsp;GitHub CI<br><img src="https://cdn.simpleicons.org/vercel/C48600" width="20" align="absmiddle" alt="">&nbsp;Vercel</td>
<td>Python tests, plus every page and control in Chrome, Firefox and Safari's engine</td>
</tr>
</table>

**Why trust the numbers**

- **No peeking.** A test rewrites all data after a given moment and checks that no earlier model input moves.
- **The detector is tested.** It finds 84% of planted errors while flagging 3.1% of trips. The original rule finds 58% and flags 15.5%.
- **Claims carry intervals.** Model differences use a bootstrap over whole days.
- **Results repeat.** Two full runs from the raw files gave identical forecasts and scores.

<img src="docs/readme/strip-sat.svg" width="100%" alt="">

## Run it

The results are in the repository, so the dashboard needs only Node 20.19 or newer:

```bash
git clone https://github.com/Tarankit-Baraik/Taxi-EDA.git
cd Taxi-EDA/web
npm install
npm run dev
```

Open http://localhost:5173.

<details>
<summary><b>Rebuild every result from the raw files</b></summary>

<br>

Needs Python 3.12 or newer, 4 GB of free memory and 1 GB of disk, plus up to 2 GB while it runs. From the repository's root folder:

```bash
pip install -e ".[dev]" -c requirements.lock
python -m taxi.pipeline
```

This downloads the data and rebuilds everything in about 16 minutes on a laptop with an RTX 3050 GPU. Without an NVIDIA GPU it uses the CPU, which is slower and may shift the last digits.

To restart from a later stage, add `--from` with `anomaly`, `forecast`, `explore` or `export`:

```bash
python -m taxi.pipeline --from forecast
```

</details>

<details>
<summary><b>Run the tests</b></summary>

<br>

From the root folder, for the data contract, leakage, splits, metrics and every committed JSON file:

```bash
pytest
```

From `web/`, for every page and control in Chrome, Firefox and Safari's engine:

```bash
npm run build
npx playwright install firefox webkit
npm test
```

</details>

## Docs

| Read | For |
|---|---|
| [Model card](docs/MODEL_CARD.md) | The data split, the model, results by segment and known limits |
| [EDA audit](docs/EDA_AUDIT.md) | What was kept, corrected or removed from the first version, and why |
| [Notebook](notebooks/nyc_taxi_2025.ipynb) | The whole analysis, step by step |

<details>
<summary><b>Repository map</b></summary>

<br>

| Path | Purpose |
|---|---|
| `src/taxi/pipeline.py` | Runs every stage: data, anomaly, forecast, explore, export |
| `src/taxi/ingest.py`, `contract.py` | Download and cache the source files; stop on anything unexpected |
| `src/taxi/anomaly.py`, `score.py`, `sql/` | Classify every trip as valid, corrupt or not a trip |
| `src/taxi/grid.py`, `features.py`, `split.py` | Zone-hour grid, leakage-free inputs, chronological split |
| `src/taxi/train.py`, `forecast.py`, `evaluate.py` | Fitting, parameter search, calibration, scores and intervals |
| `src/taxi/stats.py`, `explore.py` | Demand patterns, tests, the fare check and extra dashboard views |
| `schemas/`, `src/taxi/export.py` | The JSON Schemas, and the export that must pass them |
| `web/` | The dashboard: six pages in TypeScript, and its browser tests |
| `tests/` | Python tests |
| `docs/readme/` | This page's images, and `build.mjs`, which rebuilds them from the project's data |

</details>

## Limits

- Pickups are not demand. People who gave up waiting are not recorded.
- One year of data can't separate a season from a one-off change, and the model had never trained on a Thanksgiving or a Christmas.
- Anomaly flags mean "suspected". The source has no confirmed labels.
- TLC publishes its records weeks late, so a live forecast would need a direct feed.

<br>

<img src="docs/readme/strip-sun.svg" width="100%" alt="">

<div align="center">
<sub>The checker strips on this page are data: an average week of 2025, Monday to Sunday, one day per strip. Each runs from midnight to midnight, stronger colour for more pickups.<br>Data: <a href="https://www.nyc.gov/site/tlc/about/tlc-trip-record-data.page">NYC Taxi and Limousine Commission trip records</a>, 2025. An independent project, not affiliated with the City of New York.</sub>
</div>
