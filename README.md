# NYC taxi demand 2025

Forecasts hourly yellow taxi pickups in 259 New York zones from 48.7 million raw trip records, and
measures how much data cleaning really helps.

**[Open the live dashboard](https://nyc-taxi-demand.vercel.app)**

![Dashboard: pickups by zone on November 19 at 6 pm](docs/dashboard.jpg)

## Results

Tested on November and December 2025. The model never trained on those months, and no setting was chosen from them.

| Forecast | RMSE | MAE | WAPE | sMAPE | Bias |
|---|---:|---:|---:|---:|---:|
| Baseline: same hour last week | 22.84 | 6.78 | 30.9% | 63.4% | +4.5% |
| Model, 24 hours ahead | 13.98 | 4.53 | 20.6% | 53.0% | +1.7% |
| Model, 1 hour ahead | 9.91 | 3.46 | 15.8% | 49.9% | +0.5% |

- **57% lower RMSE than the baseline.** On Christmas Day the baseline misses by 162% of trips and the
  1-hour forecast by 28%.
- **Stable over time.** In a monthly rolling backtest from April to December, WAPE stays between 14.4% and 16.3%.
- **Honest uncertainty.** The 80% range covers 79% of test hours.
- **Not far from the limit.** Riders arrive at random, so even a perfect forecast would miss about 9.9% of trips.
  The best simple rival, a four-week average corrected by the last hour, misses 19.2%.

## Does cleaning help?

It depends on what the data is for.

| Forecast model trained on | RMSE | Change against raw data (95% interval) |
|---|---:|---:|
| Raw records | 10.06 | |
| All 10.8% flagged records removed | 11.77 | +1.70 (+1.29 to +2.12) |
| Only records that are not trips removed | 9.91 | −0.16 (−0.24 to −0.08) |

**For demand, strict cleaning hurts.** Most flagged records are real pickups with a broken distance or fare, so
deleting them deletes demand. Light cleaning is close to neutral: the small gain disappears when forecasts are
scored against raw counts instead.

**For fares, cleaning is essential.** On the same held-out trips, a fare model fitted on filtered data misses by
$2.79 on average, against $9.76 when fitted on raw data.

## Corrections to the first version

This project began as six EDA notebooks. Rebuilding it exposed errors in the original conclusions:

| Original claim | Corrected |
|---|---|
| Distance explains 1.1% of fare variance | 86%. A few impossible records, including a 397,994-mile trip, broke the first fit. |
| Demand rose 7.6% from November to December | Daily pickups fell 0.4%. The old rules deleted app-booked trips stored with negative fares, which stopped in December. |
| Airport trips are over 90% anomalous | About 3% at JFK. Long trips are normal there, so each trip is now compared with its own route. |

The full list of what was kept, corrected and removed is in [docs/EDA_AUDIT.md](docs/EDA_AUDIT.md).

## How it works

```
12 raw monthly files
  -> data contract       stops on missing columns, wrong types or unknown zones
  -> anomaly detection   physical rules, meter check, Isolation Forest on route-relative features
  -> demand grid         263 zones x 8,760 hours, zero-filled
  -> forecasting         XGBoost (Poisson), 1 and 24 hours ahead, calibrated 80% range
  -> validated JSON      checked against JSON Schemas, under 25 MB
  -> static dashboard    TypeScript and ECharts, no server
```

- **Runs on a laptop.** DuckDB streams the raw files, so they never have to fit in memory.
- **The detector is tested.** Known errors were planted in clean trips. It finds 84% of them while flagging 3.1% of
  trips. The original rule finds 58% and flags 15.5%.
- **Leakage is tested.** One test changes all data after a given moment and checks that no earlier model input moves.
- **Results repeat.** Two full runs from the raw files gave identical forecasts and scores.
- **Claims carry intervals.** Model differences use a bootstrap over whole days. Demand tests report effect sizes
  and Holm-adjusted p-values.

Data split, model details and known limits are in [docs/MODEL_CARD.md](docs/MODEL_CARD.md). The analysis is told step by
step in [notebooks/nyc_taxi_2025.ipynb](notebooks/nyc_taxi_2025.ipynb).

## Run it

Needs Python 3.12 or newer, Node 20.19 or newer, 4 GB of free memory and 1 GB of disk, plus up to 2 GB while it runs. A
full run takes about 16 minutes on a laptop with an RTX 3050 GPU. Without an NVIDIA GPU it uses the CPU, which is slower
and may shift the last digits.

```bash
pip install -e ".[dev]" -c requirements.lock
python -m taxi.pipeline     # downloads the data and rebuilds every result
pytest

cd web
npm install
npm run dev                 # http://localhost:5173
npm run build
npx playwright install firefox webkit
npm test                    # opens every page in Chrome, Firefox and Safari's engine, and works every control
```

`python -m taxi.pipeline --from forecast` restarts from a later stage: `data`, `anomaly`, `forecast`, `explore` or `export`.

## Limits

Pickups are not demand: people who gave up waiting are not recorded. The data covers one year, so yearly seasonality
cannot be separated from one-off change. Anomaly flags mean "suspected", because the source has no confirmed labels.

Data: [NYC TLC trip records](https://www.nyc.gov/site/tlc/about/tlc-trip-record-data.page)
