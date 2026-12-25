// Types and loading for the pre-computed artifacts in /data. Shapes are checked in CI
// against the JSON Schemas in /schemas.

export type Horizon = "h1" | "h24";
export type Metrics = { rmse: number; mae: number; smape: number; wape: number; bias_pct: number };
export type MetricKey = keyof Metrics;
export type Scores = { naive: Metrics } & Record<Horizon, Metrics>;
export type Interval = { diff: number; low: number; high: number };
type Row = (number | null)[];

export interface Zone { id: number; name: string; borough: string; mean: number; modelled: boolean }

export interface MapDay {
  date: string;
  source: "test" | "backtest" | null;
  actual: number[][];
  /** Forecasts in tenths of a trip. */
  h1: Row[] | null;
  h24: Row[] | null;
}

export interface Series {
  zone: number;
  start: string;
  actual: number[];
  naive: Row;
  h1: { point: Row; low: Row; high: Row };
  h24: { point: Row; low: Row; high: Row };
}

export type Arm = "naive" | "raw" | "strict" | "count_aware";

export interface Benchmark {
  zones: number;
  hours: number;
  arms: Record<Arm, Metrics>;
  arms_vs_all_records: Record<Arm, Metrics>;
  differences: Record<"raw_vs_naive" | "strict_vs_raw" | "count_aware_vs_raw", { rmse: Interval; mae: Interval }>;
  horizons: Scores;
  segments: ({ group: string; name: string } & Scores)[];
  intervals: Record<Horizon, {
    target_pct: number; coverage_pct: number; uncalibrated_pct: number; mean_width: number;
    by_tier: Record<string, number>; holidays_pct: number;
  }>;
  unserved_pct: Record<"naive" | Horizon, number>;
  search: { params: Record<string, number>; rounds: number; tuning_rmse: number }[];
}

type FareArm = "raw" | "old_rules" | "filtered";

export interface Anomalies {
  reasons: string[];
  class_of_reason: number[];
  total_records: number;
  by_reason: number[];
  by_month: number[][];
  by_hour: number[][];
  scatter: {
    miles: number[]; minutes: number[]; fare: number[];
    reason: number[]; month: number[]; zone: number[]; not_shown: number;
  };
  /** The longest ride and the highest fare that any raw record claims. */
  largest: { miles: number; fare: number };
  detector_benchmark: {
    method: string; flagged_pct: number; precision: number; recall: number;
    recall_by_kind: Record<string, number>;
  }[];
  zone_flag_rates: { zone: string; old_rule_pct: number; new_detector_pct: number }[];
  meter_formula: { base: number; per_mile: number; per_minute: number };
  fare_check: {
    holdout_trips: number;
    models: Record<FareArm, { coefficients: { base: number; per_mile: number; per_minute: number }; mae: number; median_error: number; within_5_dollars_pct: number }>;
    fare_distance_r2: Record<FareArm, number>;
  };
  zones: Record<string, string>;
}

type HeatCells = { bias_pct: number[][]; wape: number[][] };
export interface ErrorHeatmap { weekdays: string[]; horizons: Record<Horizon, Record<string, HeatCells>> }

export interface Attribution {
  global: { feature: string; label: string; importance: number; direction: number | null }[];
  by_zone_features: string[];
  by_zone: Record<string, number[]>;
  local: {
    label: string; zone: number; time: string; actual: number; predicted: number; base: number;
    contributions: { label: string; value: number | null; factor: number }[];
  }[];
  group_ablation: Record<string, number>;
}

export interface Eda {
  hour_by_weekday: number[][];
  monthly: { month: number[]; pickups_per_day: number[]; old_cleaning_per_day: number[]; raw_per_day: number[] };
  concentration: {
    gini: number; top_10_share: number; top_50_share: number; rank_stability: number;
    zero_zone_hours_pct: number; cumulative_share: number[];
  };
  boroughs: Record<string, number>;
  top_zones: { zone: number; name: string; pickups: number }[];
  total_pickups: number;
  total_records: number;
  distributions: Record<"miles" | "minutes" | "mph", { percentiles: Record<string, number>; edges: number[]; share: number[] }>;
  tests: {
    question: string; test: string; groups: string[]; medians: number[]; n: number[];
    effect: number; p: string; p_holm: string;
  }[];
}

export type Backtest = Record<Horizon, { month: number; naive: Metrics; retrained: Metrics; frozen: Metrics | null }[]>;

export interface Manifest {
  generated_at: string; code_commit: string | null; seed: number; device: string;
  splits: Record<string, [string, string]>; params: Record<string, number>; packages: Record<string, string>;
}

export interface Year {
  start: string; pickups: number[]; hour_by_month: number[][]; holidays: Record<string, string>;
  /** Pickups against a usual day of the same weekday, in percent. */
  holiday_change: Record<string, number>;
  moments: { title: string; context: string; zone: number; time: string; pickups: number; usual: number; city: number; city_usual: number }[];
}

export interface Rhythms {
  /** Share of all variation explained by a fixed average per zone, and per zone, weekday and hour. */
  timetable_pct: { zone: number; zone_and_hour: number };
  explained_pct: number[];
  groups: { name: string; zones: number; pickup_share: number; weekday: number[]; weekend: number[] }[];
  zones: { id: number; group: number; x: number; y: number; peak: number }[];
}

export interface Flows {
  /** [pickup zone, drop-off zone, trips per day] */
  periods: Record<string, [number, number, number][]>;
  same_zone_pct: number;
  from_zone: Record<string, [number, number][]>;
  /** Per period and zone: cabs a day that arrive with a rider minus cabs that leave with one. */
  balance: Record<string, number[]>;
  app_pct: { month: number[]; hour: number[] };
}

/** Lists of 24 hold one value per hour of the day. */
export interface Economy {
  mph: { weekday: number[]; weekend: number[] };
  fare_per_hour: number[];
  jfk_to_midtown_minutes: number[];
  receipt: { lines: [string, number][]; total: number; miles: number; minutes: number };
  congestion_fee_pct: number;
}

export interface Diagnostics {
  within: number[];
  ecdf: Record<"naive" | Horizon, number[]>;
  /** [mean forecast, mean actual] per bin */
  calibration: Record<Horizon, [number, number][]>;
  residuals: { predicted: number[]; error: number[]; inside: number[] };
  rivals: { name: string; wape: number }[];
  /** The miss of a perfect forecast when riders arrive at random, in % of trips. */
  luck: { all: number; tiers: { name: string; zones: number; miss: number; luck: number }[] };
  days: { start: string; h1: number[]; naive: number[] };
}

export interface Behaviour {
  learning: { rounds: number[]; train: number[]; tune: number[] };
  pdp: { feature: string; label: string; x: number[]; lines: number[][] }[];
  /** pickups[zone][day][holiday][last hour][past weeks][hour] */
  whatif: { zones: number[]; days: string[]; factors: number[]; pickups: number[][][][][][] };
  beeswarm: { label: string; effect: number[]; value_rank: (number | null)[] }[];
}

const cache = new Map<string, Promise<unknown>>();

export function load<T>(name: string): Promise<T> {
  let request = cache.get(name);
  if (!request) {
    request = fetch(`${import.meta.env.BASE_URL}data/${name}`).then((response) => {
      if (!response.ok) throw new Error(`${name} could not be loaded (HTTP ${response.status})`);
      return response.json();
    });
    // A failed request may be retried later.
    request.catch(() => cache.delete(name));
    cache.set(name, request);
  }
  return request as Promise<T>;
}
