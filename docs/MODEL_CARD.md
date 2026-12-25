# Model card: hourly taxi pickups by zone

## Purpose
Forecast recorded yellow taxi pickups per TLC zone and hour, 1 hour and 24 hours ahead. Built as a
portfolio project on public data. Suitable for comparing methods and studying demand patterns, not
for running a fleet.

## Data
- **Source:** NYC TLC yellow taxi trip records, January-December 2025, 48,722,602 records.
- **Target:** pickups per zone and hour after removing refund copies and records with no movement.
  Trips with a broken distance, time or fare still count, because a pickup happened.
- **Grid:** 263 zones by 8,760 hours, zero-filled. Models cover the 259 zones with pickups in the
  first quarter.

## Split
| Part | Dates | Use |
|---|---|---|
| Train | Jan 8 - Sep 30 | Fitting. The first week only supplies lags. |
| Tune | Oct 1 - 15 | Parameter search and early stopping |
| Calibrate | Oct 16 - 31 | Width of the 80% range |
| Test | Nov 1 - Dec 31 | Reported results |

The two clock-change hours are left out of fitting and scoring.

## Model
- XGBoost with a Poisson objective and 27 inputs: demand lags, rolling means and deviations,
  neighbouring zones, citywide level, cyclical time, holidays and zone attributes.
- The 80% range comes from quantile models, then conformal calibration per demand tier.
- The month of the year is left out. The model trains on January-September, so November and December
  would be values it has never seen, and adding month raised tuning error.

## Leakage controls
- Every demand input ends at least one full horizon before the hour being forecast. A test changes all
  data from a given moment onward and checks that no earlier input moves.
- The anomaly detector, route medians and zone averages are fitted on January-September only.
- The rolling backtest recomputes zone averages for each fold. It reuses the parameters chosen in
  October, so its April-September months are slightly optimistic.

## Results
| Test, Nov 1 - Dec 31 (259 zones, 1,463 hours) | RMSE | MAE | WAPE | sMAPE | Bias |
|---|---:|---:|---:|---:|---:|
| Same hour last week | 22.84 | 6.78 | 30.9% | 63.4% | +4.5% |
| 24 hours ahead | 13.98 | 4.53 | 20.6% | 53.0% | +1.7% |
| 1 hour ahead | 9.91 | 3.46 | 15.8% | 49.9% | +0.5% |

| WAPE by segment | Same hour last week | 24 hours ahead | 1 hour ahead |
|---|---:|---:|---:|
| Busy (50+ per hour) | 27.0% | 17.3% | 12.4% |
| Medium (5-50) | 40.1% | 27.8% | 23.0% |
| Quiet (under 5) | 84.6% | 67.3% | 63.2% |
| Manhattan | 27.5% | 17.7% | 12.8% |
| Queens | 71.1% | 55.2% | 51.1% |
| Brooklyn | 63.9% | 47.7% | 42.3% |
| Bronx | 90.8% | 72.3% | 68.9% |
| Airports | 33.4% | 23.7% | 18.6% |
| Ordinary days | 29.2% | 19.9% | 15.5% |
| Federal holidays | 79.0% | 39.7% | 22.7% |
| Thanksgiving | 99.7% | 49.3% | 26.2% |
| Christmas Day | 161.7% | 58.9% | 27.7% |

| WAPE of simpler forecasts, same test hours | |
|---|---:|
| Same hour last week | 30.9% |
| Same hour yesterday | 30.8% |
| Average of four weeks | 26.5% |
| The hour before | 26.1% |
| Linear Poisson model, same inputs | 19.3% |
| Average of four weeks, scaled to the last hour | 19.2% |
| This model, 1 hour ahead | 15.8% |
| Perfect forecast, if arrivals are Poisson | 9.9% |

The last row is an estimate. It assumes that arrivals are independent and that the model's forecast is close to the
true rate. The linear model is fitted on every third training hour.

The 80% range covers 79.0% of test hours at 1 hour and 78.0% at 24 hours. It is too
narrow in busy zones (77.5% and 72.9%) and on federal holidays (75.6% and 71.5%).

WAPE is the total absolute error as a share of pickups. sMAPE is shown because it is common, but 39% of
zone-hours have no pickups and a small miss on a zero scores 200%, so it says little about quiet zones.

## Limits
- **Pickups are not demand.** People who gave up waiting are invisible.
- **One year.** Yearly seasonality cannot be separated from one-off change.
- **Unseen holidays.** The model has never trained on a Thanksgiving or a Christmas.
- **Quiet zones.** Most have no pickup in a typical hour, so relative error there is large.
- **Fresh data needed.** The 1-hour forecast assumes the previous hour's trips are known. TLC publishes
  with a delay of weeks, so a live version would need a direct feed.
- **Suspected, not proven.** Anomaly flags have no ground truth. Detector scores come from planted errors,
  whose size and mix were chosen by the author.
- **Test months were seen during development.** An early prototype used them, and they were scored several
  times while the code was being built. No setting was chosen from those scores, but this was not a single
  untouched look.
- **Ablation tuning.** Parameters were tuned on the count-aware data, which slightly favours that arm.
