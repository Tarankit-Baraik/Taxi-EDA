# EDA audit

The project began as six notebooks. This page records what was kept, corrected or removed, and why.
The rule: an analysis stays only if it informs a cleaning rule, a model feature, or a spatial or
temporal demand pattern. The original notebooks remain in the git history at commit `6e08f1f`.

## Corrected

Re-checking the original findings turned up four errors. All of them came from the cleaning and
outlier rules.

| Original finding | What was wrong | Corrected finding |
|---|---|---|
| "43,921,426 trips after cleaning (90.15% retention)" | The rules dropped every negative fare. About 2.05 million of those rows are app-booked trips (`payment_type = 0`), which typically have a normal distance and duration but a negative fare field. | 47.6 million pickups in the 263 mapped zones |
| Month-to-month demand comparisons | The negative-fare quirk varies by month and stops in December. The old rules dropped 13.3% of November rows but 6.4% of December rows, which created a 7.6% rise in daily pickups. | Daily pickups fell 0.4% from November to December |
| "Distance explains only 1.1% of fare variance" | A few impossible records dominated the fit, including a 397,994-mile trip and a $863,372 fare. | Distance alone explains 86% |
| "Airport zones flagged at 90%+" by the anomaly rule | A citywide threshold treats every long trip as abnormal. | About 3% of JFK trips are flagged when each trip is compared with its own route |

## Kept, recomputed on corrected data

| Analysis | Original notebook | Why it stays |
|---|---|---|
| Missing values, invalid values, date integrity | 01 | Became the data contract (`contract.py`) and the physical rules (`sql/trips.sql`) |
| Monthly demand trend | 02, 03 | Shows the effect of the cleaning fix, and motivates the monthly backtest |
| Hour by weekday demand | 03 | Main source of the hour, weekday and weekend features |
| Weekday and weekend test | 03 | Daily totals do not differ but late-night demand does, so the model needs hour and weekday together |
| Distance, duration and speed percentiles | 03 | Set the physical limits and describe valid trips |
| Distance and fare relationship | 03, 04 | Basis of the meter check, and the clearest proof that cleaning matters |
| Zone concentration and rank stability | 05 | Explains the sparse grid and the error reporting by demand tier |
| Borough shares | 05 | Used as error segments |

## Removed

| Analysis | Original notebook | Why it went |
|---|---|---|
| Exact-duplicate check | 01 | Found one row in 48.7 million. Refund copies, which it missed, are now detected. |
| Payment-method breakdown and tests | 01, 04 | No effect on zone demand. Only the `payment_type = 0` fare quirk mattered, and it is now a rule. |
| Tip rates, tip correlations, tolls, surcharges | 02, 04 | No effect on anomalies or demand |
| Revenue trends and revenue maps | 02, 05 | Not a forecast target |
| Passenger-count analysis | 03 | Missing for about a quarter of rows, and unrelated to pickups per hour |
| Correlation matrices, VIF, residual plots | 02, 03, 04 | Diagnostics for a fare model that the outliers had already broken |
| Origin-destination flow maps | 05 | Replaced by route medians inside the detector |
| Citywide IQR and multivariate outlier rules | 03, 06 | Kept only as the baseline the new detector is measured against |
| Box plots, static choropleths, HTML exports | 02, 03, 05 | Replaced by the interactive dashboard |
