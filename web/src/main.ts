import "@fontsource-variable/overpass/wght.css";
import "./style.css";
import { anomalyView } from "./anomalies";
import { backtestView, benchmarkView, heatmapView } from "./benchmark";
import { type Anomalies, type Attribution, type Backtest, type Benchmark, type Eda, type ErrorHeatmap, type Horizon, load, type Manifest, type Zone } from "./data";
import { driversView, edaView } from "./drivers";
import { mapView, seriesView } from "./map";
import { $, el, one, signed, whole } from "./ui";

export interface State {
  zone: number;
  horizon: Horizon;
  setZone(zone: number): void;
}

const listeners: { zone: (() => unknown)[]; horizon: (() => unknown)[] } = { zone: [], horizon: [] };
const state: State = {
  zone: 161, // Midtown Center
  horizon: "h1",
  setZone(zone) {
    state.zone = zone;
    for (const update of listeners.zone) void update();
  },
};

/** Report a failure inside its own section, so one missing file does not blank the page. */
async function start(section: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    console.error(error);
    $(`${section} .status`).textContent = `This section could not load: ${(error as Error).message}. Check your connection and reload the page.`;
  }
}

const horizons = document.querySelectorAll<HTMLSelectElement>(".horizon");
for (const select of horizons) {
  select.addEventListener("change", () => {
    state.horizon = select.value as Horizon;
    for (const other of horizons) other.value = select.value;
    for (const update of listeners.horizon) void update();
  });
}

const zones = load<Zone[]>("zones.json"), benchmark = load<Benchmark>("benchmark.json"), eda = load<Eda>("eda.json");

void start("#map-section", async () => {
  const [z, shapes, b, e] = await Promise.all([zones, load<object>("zones.geojson"), benchmark, eda]);
  $("#summary").textContent =
    `This model forecasts hourly yellow taxi pickups for ${b.zones} zones. On two unseen months its typical error is ${one(b.horizons.h1.mae)} trips per zone and hour, ` +
    `against ${one(b.horizons.naive.mae)} for repeating last week. It rests on ${one(e.total_records / 1e6)} million trip records from 2025, each checked before it counted.`;
  const map = mapView(state, z, shapes), series = seriesView(state, z);
  listeners.zone.push(map, series);
  listeners.horizon.push(map, series);
  await Promise.all([map(), series()]);
});

void start("#benchmark-section", async () => {
  const [b, months] = await Promise.all([benchmark, load<Backtest>("backtest.json")]);
  benchmarkView(b);
  const backtest = backtestView(state, months);
  listeners.horizon.push(backtest);
  backtest();
});

void start("#heatmap-section", async () => {
  const heatmap = heatmapView(state, await load<ErrorHeatmap>("error_heatmap.json"));
  listeners.horizon.push(heatmap);
  heatmap();
});

void start("#anomaly-section", async () => anomalyView(await load<Anomalies>("anomalies.json")));

void start("#drivers-section", async () => {
  const [z, a, e] = await Promise.all([zones, load<Attribution>("attribution.json"), eda]);
  const drivers = driversView(state, a, z);
  listeners.zone.push(drivers);
  drivers();
  edaView(e);
});

void start("#methods-section", async () => {
  const [m, b] = await Promise.all([load<Manifest>("manifest.json"), benchmark]);
  const day = (stamp: string) => new Date(stamp.replace(" ", "T")).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const range = (name: string) => m.splits[name].map(day).join(" to ");
  const i = b.intervals;
  const notes: [string, string][] = [
    ["Data split", `Training uses ${range("train")}. ${range("tune")} picks the settings, ${range("calibrate")} sets the width of the 80% range, and ${range("test")} is used only for scoring, never to choose settings. No input looks past the moment the forecast is made.`],
    ["Model", `Gradient-boosted trees (XGBoost) with a Poisson objective. The 24-hour forecast uses only data at least 24 hours old. The comparison forecast is the same zone and hour one week earlier.`],
    ["80% range", `It covers ${one(i.h1.coverage_pct)}% of test hours for the 1-hour forecast and ${one(i.h24.coverage_pct)}% for the 24-hour one. On federal holidays coverage is ${one(i.h1.holidays_pct)}% and ${one(i.h24.holidays_pct)}%.`],
    ["Pickups are not demand", "Records show trips that happened. People who gave up waiting, or used another service, are invisible here."],
    ["Christmas is new to the model", `It trained on earlier 2025 holidays but never on a Thanksgiving or Christmas. Overall it leans ${signed(b.horizons.h1.bias_pct)}% on the test months.`],
    ["One year only", "The project covers 2025 alone, so it cannot separate yearly seasonality from one-off change."],
    ["Clock changes", "March 9 at 2 am never happened and November 2 at 1 am happened twice. Both hours are left out of training and scoring."],
    ["Taxi placement", "The unserved-trip figures assume one trip per taxi per hour and no driving to another zone. Use them to compare forecasts, not to plan a fleet."],
  ];
  $("#methods").append(el("dl", {}, ...notes.flatMap(([term, text]) => [el("dt", {}, term), el("dd", {}, text)])));
  $("#build").textContent = `Results built ${new Date(m.generated_at).toLocaleDateString("en-US", { dateStyle: "long" })}${m.code_commit ? ` from commit ${m.code_commit}` : ""}, random seed ${whole.format(m.seed)}.`;
});
