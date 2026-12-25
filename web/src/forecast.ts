import { axis, chart, colors, fade, HOURS, indexOf, key, legend, type Option, shapes, valueAxis, values } from "./chart";
import {
  type Arm, type Backtest, type Benchmark, type Diagnostics, type ErrorHeatmap, type Horizon, type Interval, load, type MetricKey, type Metrics, type Series, type Year, type Zone,
} from "./data";
import {
  $, bars, checked, el, facts, hourLabel, longDate, MONTHS, one, options, signed, start, table, tip, token, two, whenNear, whole, zoneOptions,
} from "./ui";
import { hourAt, seriesOption, stamp } from "./week";

const ARMS: Record<Arm, string> = {
  naive: "Last week's value", strict: "Model, all flagged records removed", raw: "Model, raw records", count_aware: "Model, only non-trips removed",
};
const NAMES = { naive: "Last week's value", h24: "24 hours ahead", h1: "1 hour ahead" } as const;
type Line = keyof typeof NAMES;
const LINES = Object.keys(NAMES) as Line[];
const HORIZONS: Horizon[] = ["h1", "h24"];
/** The five marks of a forecast carry the same names in every table. */
const MARKS = ["Trips missed (WAPE)", "Average miss (MAE)", "Big misses (RMSE)", "Relative miss (sMAPE)", "Lean (bias)"];
const marks = (m: Metrics) => [`${one(m.wape)}%`, two(m.mae), two(m.rmse), `${one(m.smape)}%`, `${signed(m.bias_pct)}%`];
const tone = (): Record<Line, string> => ({ naive: colors().base, h24: colors().day, h1: colors().model });
/** Shapes differ as well as colours, so the three forecasts stay apart in greyscale. */
const SYMBOL: Record<Line, string> = { naive: "rect", h24: "diamond", h1: "circle" };
const percentAxis = (name: string, extra: object = {}) => valueAxis(name, { axisLabel: { color: colors().soft, fontSize: 13, formatter: "{value}%" }, ...extra });

void start("#kpis", async () => {
  const b = await load<Benchmark>("benchmark.json");
  facts("#kpis", [
    [`${one(b.horizons.h1.wape)}%`, "of trips missed, looking one hour ahead"],
    [`${one(b.horizons.naive.wape)}%`, "of trips missed when last week is repeated"],
    [one(b.horizons.h1.mae), "trips off in the average zone and hour"],
    [`${whole.format(b.intervals.h1.coverage_pct)}%`, `of hours land inside the ${b.intervals.h1.target_pct}% range`],
  ]);
});

void start("#explorer", async () => {
  const zones = await load<Zone[]>("zones.json"), zone = $<HTMLSelectElement>("#zone"), range = $<HTMLSelectElement>("#range"), details = $<HTMLDetailsElement>("#series-details");
  const naive = $<HTMLInputElement>("#show-naive"), band = $<HTMLInputElement>("#show-band"), wanted = Number(new URLSearchParams(location.search).get("zone"));
  options(zone, zoneOptions(zones), String(zones[wanted - 1]?.modelled ? wanted : 161));
  const period = (): [number, number] => {
    const [from, to] = range.value.split(",");
    return [Date.parse(`${from}T00:00Z`), Date.parse(`${to}T23:00Z`)];
  };
  const horizon = () => checked("horizon") as Horizon;
  let series = await load<Series>(`series/${zone.value}.json`), window = period();
  const view = chart("#series", () => seriesOption(series, horizon(), { naive: naive.checked, band: band.checked }, window, true), (instance) =>
    instance.on("datazoom", () => {
      const { startValue, endValue } = (instance.getOption() as { dataZoom: { startValue: number; endValue: number }[] }).dataZoom[0];
      window = [startValue, endValue];
      describe();
    }));
  function describe(): void {
    const { point, low, high } = series[horizon()], at = series.actual.map((_, i) => hourAt(series, i));
    const shown = at.flatMap((t, i) => (t >= window[0] && t <= window[1] && point[i] !== null && series.naive[i] !== null ? [i] : []));
    const total = shown.reduce((a, i) => a + series.actual[i], 0), miss = (row: (number | null)[]) => (100 * shown.reduce((a, i) => a + Math.abs(row[i]! - series.actual[i]), 0)) / total;
    const ranged = shown.filter((i) => low[i] !== null), inside = ranged.filter((i) => series.actual[i] >= low[i]! && series.actual[i] <= high[i]!).length;
    $("#series-text").textContent = total
      ? `${zones[series.zone - 1].name}, ${stamp.format(window[0])} to ${stamp.format(window[1])}: ${whole.format(total)} pickups. The forecast missed ${one(miss(point))}% of them and last week's value ${one(miss(series.naive))}%. ` +
        (ranged.length ? `${whole.format((100 * inside) / ranged.length)}% of hours fall inside the 80% range.` : "")
      : `${zones[series.zone - 1].name} had no pickups in this period.`;
    if (!details.open) return;
    const text = (v: number | null) => (v === null ? null : whole.format(v));
    table($("#series-table"), "Pickups per hour", ["Hour", "Actual", "Forecast", "Low", "High", "Last week"],
      shown.map((i) => [stamp.format(at[i]), whole.format(series.actual[i]), text(point[i]), text(low[i]), text(high[i]), text(series.naive[i])]));
  }
  const pick = async () => {
    const id = zone.value, next = await load<Series>(`series/${id}.json`);
    if (id !== zone.value) return; // a newer choice is on its way
    series = next;
    view.draw(); describe();
  };
  zone.addEventListener("change", () => void start("#explorer", pick));
  range.addEventListener("change", () => { window = period(); view.draw(); describe(); });
  details.addEventListener("toggle", describe);
  $("#explorer form").addEventListener("change", (e) => { if ((e.target as Element).matches("input")) { view.draw(); describe(); } });
  describe();
});

whenNear("#report", async () => {
  const b = await load<Benchmark>("benchmark.json"), { naive, h1 } = b.horizons;
  $("#report-text").textContent =
    `${whole.format(b.zones * b.hours)} forecasts were marked, one for each of ${b.zones} zones in ${whole.format(b.hours)} hours. RMSE punishes a big miss hardest, and there the hour-ahead model is ${whole.format(100 * (1 - h1.rmse / naive.rmse))}% better than last week. ` +
    "sMAPE looks harsh on everyone, because one trip missed on an empty street counts as a total failure.";
  table($("#report-table"), "November and December, every zone and hour. MAE and RMSE are in trips", ["Forecast", ...MARKS],
    LINES.map((k) => [NAMES[k], ...marks(b.horizons[k])]));
});

whenNear("#compare", async () => {
  const data = await load<Benchmark>("benchmark.json"), metric = $<HTMLSelectElement>("#metric"), truth = $<HTMLSelectElement>("#truth");
  const verdict = (i: Interval) =>
    `${i.high < 0 ? "lowers" : i.low > 0 ? "raises" : "does not clearly change"} the error by ${two(Math.abs(i.diff))} trips (95% interval ${signed(i.low, two)} to ${signed(i.high, two)})`;
  const d = data.differences, all = data.arms_vs_all_records;
  $("#compare-text").textContent =
    `Removing every flagged record ${verdict(d.strict_vs_raw.rmse)}, because many flagged records are real pickups with a broken distance or fare. Removing only refunds and records without movement ${verdict(d.count_aware_vs_raw.rmse)}.`;
  $("#compare-note").textContent =
    `That last gain depends on what counts as the truth. Scored against every raw record, the two models reach ${two(all.count_aware.rmse)} and ${two(all.raw.rmse)}, so light cleaning is close to neutral. Against last week’s value there is no such doubt: even the model on raw records ${verdict(d.raw_vs_naive.rmse)}.`;
  const arms = Object.keys(ARMS) as Arm[], unit = (k: MetricKey) => (k === "wape" || k === "smape" ? "%" : "");
  const update = () => {
    const k = metric.value as MetricKey, scores = data[truth.value as "arms" | "arms_vs_all_records"];
    $("#compare-bars").replaceChildren(bars(`${metric.selectedOptions[0].text}, forecasts made 1 hour ahead`, arms.map((a) => ({ label: ARMS[a], value: scores[a][k], text: two(scores[a][k]) + unit(k), dark: a === "naive" }))));
  };
  $("#compare form").addEventListener("change", update);
  update();
  table($("#compare-table"), "November and December, scored against corrected pickups. MAE and RMSE are in trips", ["Forecast", ...MARKS],
    arms.map((a) => [ARMS[a], ...marks(data.arms[a])]));
  const gain = (i: Interval) => `${signed(i.diff, two)} (${signed(i.low, two)} to ${signed(i.high, two)})`;
  table($("#gain-table"), "Change in error, in trips, with its 95% interval", ["Comparison", MARKS[1], MARKS[2]],
    ([["All flagged records removed, against raw", d.strict_vs_raw], ["Only non-trips removed, against raw", d.count_aware_vs_raw], ["Raw records, against last week's value", d.raw_vs_naive]] as const)
      .map(([name, i]) => [name, gain(i.mae), gain(i.rmse)]));
});

whenNear("#curb", async () => {
  const [{ unserved_pct: left }, year] = await Promise.all([load<Benchmark>("benchmark.json"), load<Year>("year.json")]);
  $("#curb-crowds").append(...LINES.map((k) => el("div", { class: "plate" }, el("h3", {}, NAMES[k]), el("p", { class: "figure" }, el("b", {}, one(left[k])), " ", el("span", {}, "of 100 riders")),
    el("div", { class: "crowd", "aria-hidden": "true" }, ...Array.from({ length: 100 }, (_, i) => el("i", i < Math.round(left[k]) ? { class: "left" } : {}))))));
  const tested = year.pickups.slice(304), daily = tested.reduce((a, b) => a + b, 0) / tested.length; // from November 1
  $("#curb-text").textContent =
    `Between the first crowd and the last lie about ${whole.format(Math.round(((left.naive - left.h1) / 100) * daily / 100) * 100)} riders a day. ` +
    "The picture compares forecasts and is not a plan for a fleet: here each cab takes one trip an hour and stays in its zone.";
});

whenNear("#rivals", async () => {
  const { rivals, luck } = await load<Diagnostics>("diagnostics.json"), model = rivals.at(-1)!, last = rivals[0], best = rivals.at(-2)!;
  $("#rivals-text").textContent =
    `Riders turn up at random, like the first drops of rain. Even a forecast that knew the true average of every street would miss about ${one(luck.all)}% of trips. This one misses ${one(model.wape)}%, so ${whole.format((100 * (last.wape - model.wape)) / (last.wape - luck.all))}% of the gap between last week’s value and perfection is closed.`;
  $("#rivals-bars").append(bars("Trips missed, November and December",
    [...rivals, { name: "Perfect forecast, only chance left", wape: luck.all }].map((r) => ({ label: r.name, value: r.wape, text: `${one(r.wape)}%`, dark: r !== model }))));
  $("#rivals-note").textContent = `The closest rival, ${best.name.toLowerCase()}, misses ${one(best.wape)}%. It takes the usual count for that hour and corrects it by how busy the last hour was.`;
  const kinds = luck.tiers.map((t) => t.name.split(" (")[0]);
  chart("#luck", () => {
    const c = colors(), part = (name: string, data: number[], color: string, ink: string) => ({
      name, type: "bar", stack: "all", barMaxWidth: 44, data, itemStyle: { color, borderColor: c.surface, borderWidth: 1 }, emphasis: { disabled: true },
      label: { show: true, color: ink, fontSize: 14, fontWeight: 650, formatter: (p: { value: number }) => one(p.value) },
    });
    return {
      grid: { left: 66, right: 12, top: 62, bottom: 30 }, legend: legend(["Chance", "Room to improve"], { itemHeight: 12, itemWidth: 12 }),
      tooltip: { trigger: "axis", axisPointer: { type: "none" }, formatter: (p) => { const t = luck.tiers[indexOf(p)]; return tip(`${t.name}, ${t.zones} zones`, [{ color: c.axis, value: `${one(t.luck)}%`, label: "missed by pure chance" }, { color: c.model, value: `${one(t.miss - t.luck)}%`, label: "missed by the model" }]); } },
      xAxis: axis({ type: "value", min: 0, axisLine: { show: false }, axisLabel: { color: c.soft, fontSize: 13, formatter: "{value}%" } }),
      yAxis: axis({ type: "category", inverse: true, data: kinds, axisLine: { show: false }, axisLabel: { color: c.ink, fontSize: 14 } }),
      series: [part("Chance", luck.tiers.map((t) => t.luck), c.axis, c.ink), part("Room to improve", luck.tiers.map((t) => t.miss - t.luck), token("seq-3"), "#191712")],
    } as Option;
  });
  const left = luck.tiers.map((t) => one(t.miss - t.luck));
  $("#luck-text").textContent = `Quiet streets look hopeless, yet nearly all of their error is chance. Take it away and every kind of street is about equally hard: ${left[0]}, ${left[1]} and ${left[2]} points remain.`;
});

whenNear("#months", async () => {
  const [months, d] = await Promise.all([load<Backtest>("backtest.json"), load<Diagnostics>("diagnostics.json")]);
  const names = months.h1.map((r) => MONTHS[r.month - 1]), rows: Record<Line, number[]> = {
    naive: months.h1.map((r) => r.naive.wape), h24: months.h24.map((r) => r.retrained.wape), h1: months.h1.map((r) => r.retrained.wape),
  };
  const last = months.h1.filter((r) => r.frozen), lean = [...months.h24].sort((a, b) => a.retrained.bias_pct - b.retrained.bias_pct), low = lean[0], high = lean.at(-1)!;
  const month = (r: { month: number }) => new Date(2025, r.month - 1).toLocaleDateString("en-US", { month: "long" });
  $("#months-text").textContent =
    "Each month is forecast by a model that knew only the months before it. Stop refreshing it, and it ages slowly: " +
    last.map((r) => `${MONTHS[r.month - 1]} goes from ${one(r.retrained.wape)}% to ${one(r.frozen!.wape)}%`).join(" and ") + ". " +
    `The turn of the season is the hardest to see a day ahead: it guessed ${one(high.retrained.bias_pct)}% too many trips in ${month(high)} and ${one(-low.retrained.bias_pct)}% too few in ${month(low)}.`;
  const line = (k: Line, data: unknown[], extra: object = {}) => ({
    name: NAMES[k], type: "line", data, symbol: SYMBOL[k], symbolSize: 9, lineStyle: { width: 2.5, color: tone()[k] }, itemStyle: { color: tone()[k], borderColor: colors().surface, borderWidth: 1.5 }, emphasis: { disabled: true }, ...extra,
  });
  chart("#months-chart", () => ({
    grid: { left: 40, right: 12, top: 62, bottom: 26 }, legend: legend(Object.values(NAMES)),
    tooltip: { trigger: "axis", formatter: (p) => { const i = indexOf(p); return tip(names[i], LINES.map((k) => ({ color: tone()[k], value: `${one(rows[k][i])}%`, label: NAMES[k].toLowerCase() }))); } },
    xAxis: axis({ type: "category", data: names }), yAxis: percentAxis("Trips missed", { min: 0 }),
    series: LINES.map((k) => line(k, rows[k])),
  }) as Option);
  table($("#months-table"), "Trips missed as a share of all trips (WAPE)", ["Month", ...Object.values(NAMES), "24 hours, no retraining", "1 hour, no retraining", "Lean, 24 hours", "Lean, 1 hour"],
    months.h1.map((r, i) => {
      const day = months.h24[i], old = (x: typeof r) => (x.frozen ? `${one(x.frozen.wape)}%` : null);
      return [names[i], ...LINES.map((k) => `${one(rows[k][i])}%`), old(day), old(r), `${signed(day.retrained.bias_pct)}%`, `${signed(r.retrained.bias_pct)}%`];
    }));

  const { start: first, h1, naive } = d.days, date = (i: number) => new Date(Date.parse(first) + i * 864e5).toISOString().slice(0, 10);
  chart("#days-chart", () => ({
    grid: { left: 44, right: 12, top: 62, bottom: 26 }, legend: legend([NAMES.naive, NAMES.h1]),
    tooltip: { trigger: "axis", formatter: (p) => { const i = indexOf(p); return tip(longDate(date(i)), [{ color: tone().naive, value: `${one(naive[i])}%`, label: "missed by last week's value" }, { color: tone().h1, value: `${one(h1[i])}%`, label: "missed 1 hour ahead" }]); } },
    xAxis: axis({ type: "category", boundaryGap: false, data: h1.map((_, i) => `${MONTHS[Number(date(i).slice(5, 7)) - 1]} ${Number(date(i).slice(8))}`) }), yAxis: percentAxis("Trips missed", { min: 0 }),
    series: [line("naive", naive, { showSymbol: false }), line("h1", h1, { showSymbol: false, areaStyle: { color: fade(), opacity: 0.75 } })],
  }) as Option);
  const hardest = h1.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v).slice(0, 5);
  $("#days-text").textContent = `The five hardest days all sit on a holiday or right beside one: ${hardest.map(({ v, i }) => `${longDate(date(i)).split(", ")[1]} (${one(v)}%)`).join(", ")}.`;

  const close = d.within.indexOf(10);
  $("#close-text").textContent = `Zones with 50 or more pickups an hour. The 1-hour forecast is within 10 trips ${whole.format(d.ecdf.h1[close])}% of the time, last week's value ${whole.format(d.ecdf.naive[close])}%.`;
  chart("#close", () => ({
    grid: { left: 44, right: 16, top: 62, bottom: 48 }, legend: legend(Object.values(NAMES)),
    tooltip: { trigger: "axis", formatter: (p) => { const i = indexOf(p); return tip(`Within ${d.within[i]} trips`, LINES.map((k) => ({ color: tone()[k], value: `${one(d.ecdf[k][i])}%`, label: NAMES[k].toLowerCase() }))); } },
    xAxis: axis({ type: "value", max: 100, name: "Miss of at most this many trips", nameLocation: "middle", nameGap: 30, splitLine: { show: false } }),
    yAxis: percentAxis("Share of hours", { max: 100 }),
    series: LINES.map((k) => line(k, d.ecdf[k].map((v, i) => [d.within[i], v]), { showSymbol: false })),
  }) as Option);
});

/** Red, rose, pink and yellow at 0, 33, 64 and 100%. A colour key spaces its steps evenly, so the blend is written out percent by percent. */
const STOPS = [[0, 245, 0, 0], [33, 242, 106, 120], [64, 230, 119, 224], [100, 255, 203, 33]];
const WRONG = Array.from({ length: 101 }, (_, at) => {
  const i = Math.max(1, STOPS.findIndex(([stop]) => stop >= at)), [a, b] = [STOPS[i - 1], STOPS[i]], t = (at - a[0]) / (b[0] - a[0]);
  return `rgb(${[1, 2, 3].map((c) => Math.round(a[c] + (b[c] - a[c]) * t)).join()})`;
});

whenNear("#hours", async () => {
  const data = await load<ErrorHeatmap>("error_heatmap.json"), area = $<HTMLSelectElement>("#area");
  const areas = Object.keys(data.horizons.h1);
  options(area, areas.map((k) => [k, k]));
  const now = () => {
    const lean = checked("measure") === "bias_pct", grid = data.horizons[checked("ahead") as Horizon][area.value][checked("measure") as "bias_pct" | "wape"];
    return { lean, grid, cells: grid.flatMap((row, d) => row.map((v, h) => [h, d, v])), format: (v: number) => (lean ? `${signed(v)}%` : `${one(v)}%`) };
  };
  const slot = (h: number, d: number) => `${data.weekdays[d]} ${hourLabel(h)}`;
  const { draw } = chart("#hours-chart", () => {
    const { lean, cells, format } = now(), c = colors(), size = cells.map((x) => x[2]), limit = lean ? 20 : Math.max(20, Math.ceil(Math.max(...size) / 10) * 10), least = Math.floor(Math.min(...size) / 10) * 10;
    return {
      grid: { left: 40, right: 4, top: 4, bottom: 66 },
      tooltip: { formatter: (p) => { const [h, d, v] = values(p); return tip(slot(h, d), [{ value: format(v), label: lean ? "forecast minus actual, of pickups" : "of trips missed" }]); } },
      xAxis: axis({ type: "category", data: HOURS, axisLine: { show: false } }), yAxis: axis({ type: "category", inverse: true, data: data.weekdays, axisLine: { show: false } }),
      visualMap: lean ? key(-limit, limit, [`${limit}% too many`, `${limit}% too few`], WRONG) : key(least, limit, [`${limit}%`, `${least}%`], [...WRONG].reverse()),
      series: [{ type: "heatmap", data: cells, itemStyle: { borderColor: c.surface, borderWidth: 2, borderRadius: 4 }, emphasis: { itemStyle: { borderColor: c.ink } } }],
    } as Option;
  });
  const update = () => {
    const { lean, grid, cells, format } = now(), top = cells.reduce((a, b) => (Math.abs(b[2]) > Math.abs(a[2]) ? b : a));
    $("#hours-text").textContent = lean
      ? `Largest lean: ${slot(top[0], top[1])}, ${format(top[2])} of pickups. Red means too few were predicted, yellow too many, and pink is close to right.`
      : `Largest error: ${slot(top[0], top[1])}, ${format(top[2])} of pickups. Thin hours before dawn always look worst, because one trip is a large share.`;
    table($("#hours-table"), lean ? "Forecast minus actual, % of pickups" : "Trips missed, % of pickups", ["Hour", ...data.weekdays], HOURS.map((label, h) => [label, ...grid.map((row) => format(row[h]))]));
    draw();
  };
  $("#hours form").addEventListener("change", update);
  update();
});

whenNear("#places", async () => {
  const b = await load<Benchmark>("benchmark.json"), rows = [{ name: "All zones and hours", ...b.horizons }, ...b.segments].map((s) => ({ name: s.name, naive: s.naive.wape, h24: s.h24.wape, h1: s.h1.wape }));
  const of = (start: string) => rows.find((r) => r.name.startsWith(start))!;
  $("#places-text").textContent =
    `Where cabs are few, a single trip is a large share, so quiet zones look worst. Christmas Day is the true test: last week's value misses by ${whole.format(of("Christmas").naive)}%, the 1-hour forecast by ${whole.format(of("Christmas").h1)}%.`;
  chart("#places-chart", () => {
    const c = colors(), narrow = $("#places-chart").clientWidth < 520;
    return {
      grid: { left: narrow ? 124 : 180, right: 20, top: 40, bottom: 30 }, legend: shapes(LINES.map((k) => [NAMES[k], SYMBOL[k]])),
      tooltip: { trigger: "axis", axisPointer: { type: "none" }, formatter: (p) => { const r = rows[indexOf(p)]; return tip(r.name, LINES.map((k) => ({ color: tone()[k], value: `${one(r[k])}%`, label: NAMES[k].toLowerCase() }))); } },
      xAxis: axis({ type: "value", min: 0, axisLine: { show: false }, axisLabel: { color: c.soft, fontSize: 13, formatter: "{value}%", hideOverlap: true } }),
      yAxis: axis({ type: "category", inverse: true, data: rows.map((r) => r.name), axisLine: { show: false }, axisLabel: { color: c.ink, fontSize: narrow ? 13 : 14, width: narrow ? 116 : 170, overflow: "break" } }),
      series: [
        { type: "custom", silent: true, z: 1, data: rows.map((r, i) => [r.h1, i, r.naive]), renderItem: (_: unknown, api: any) => {
          const [x1, y] = api.coord([api.value(0), api.value(1)]), [x2] = api.coord([api.value(2), api.value(1)]);
          return { type: "rect", shape: { x: x1, y: y - 1.5, width: x2 - x1, height: 3 }, style: { fill: c.axis } };
        } },
        ...LINES.map((k) => ({ name: NAMES[k], type: "scatter", symbol: SYMBOL[k], symbolSize: k === "naive" ? 11 : 15, z: 3, itemStyle: { color: tone()[k], borderColor: c.surface, borderWidth: 1.5 }, data: rows.map((r, i) => [r[k], i]) })),
      ],
    } as Option;
  });
  table($("#places-table"), "Trips missed as a share of all trips (WAPE)", ["Where or when", ...Object.values(NAMES)], rows.map((r) => [r.name, ...LINES.map((k) => `${one(r[k])}%`)]));
});

whenNear("#trust", async () => {
  const [d, b] = await Promise.all([load<Diagnostics>("diagnostics.json"), load<Benchmark>("benchmark.json")]), i = b.intervals;
  $("#trust-text").textContent =
    `Every forecast comes with a range that should hold the truth four times out of five. At first it was too cautious and held ${one(i.h1.uncalibrated_pct)}%. Calibrated on late October, it holds ${one(i.h1.coverage_pct)}% an hour ahead and ${one(i.h24.coverage_pct)}% a day ahead.`;
  const [busy, medium, quiet] = Object.values(i.h1.by_tier).map(one);
  $("#trust-more").textContent =
    `On average the range spans ${one(i.h1.mean_width)} trips an hour ahead and ${one(i.h24.mean_width)} a day ahead. An hour ahead it holds ${busy}% of hours in busy zones, ${medium}% in medium ones and ${quiet}% in quiet ones.`;
  table($("#trust-table"), "Share of hours inside the 80% range", ["Hours", "1 hour ahead", "24 hours ahead"], [
    ["All zones", ...HORIZONS.map((h) => `${one(i[h].coverage_pct)}%`)],
    ...Object.keys(i.h1.by_tier).map((tier) => [tier, ...HORIZONS.map((h) => `${one(i[h].by_tier[tier])}%`)]),
    ["Federal holidays", ...HORIZONS.map((h) => `${one(i[h].holidays_pct)}%`)], ["All zones, before calibration", ...HORIZONS.map((h) => `${one(i[h].uncalibrated_pct)}%`)],
    ["Average width of the range", ...HORIZONS.map((h) => `${one(i[h].mean_width)} trips`)],
  ]);
  chart("#calibration", () => {
    const c = colors(), log = (name: string, extra: object) => axis({ type: "log", min: 1, max: 500, name, axisLabel: { color: c.soft, fontSize: 13 }, ...extra });
    return {
      grid: { left: 44, right: 16, top: 62, bottom: 48 }, legend: shapes([[NAMES.h1, "circle"], [NAMES.h24, "diamond"]]),
      tooltip: { formatter: (p) => { const [x, y] = values(p); return tip(`Forecast ${one(x)}`, [{ value: one(y), label: "pickups on average" }]); } },
      xAxis: log("Forecast pickups", { nameLocation: "middle", nameGap: 30, splitLine: { show: false } }), yAxis: log("Actual pickups, on average", { nameGap: 14, nameTextStyle: { align: "left", color: c.soft, fontSize: 13, padding: [0, 0, 0, -38] } }),
      series: [
        { type: "line", silent: true, showSymbol: false, data: [[1, 1], [500, 500]], lineStyle: { color: c.axis, width: 2 }, tooltip: { show: false } },
        ...(["h24", "h1"] as const).map((k) => ({ name: NAMES[k], type: "scatter", symbol: SYMBOL[k], symbolSize: k === "h1" ? 10 : 15, itemStyle: { color: tone()[k], borderColor: c.surface, borderWidth: 1 }, data: d.calibration[k] })),
      ],
    } as Option;
  });
  const r = d.residuals, part = (inside: number) => r.predicted.flatMap((x, n) => (r.inside[n] === inside ? [[x, r.error[n]]] : []));
  chart("#residuals", () => {
    const c = colors();
    return {
      grid: { left: 50, right: 16, top: 62, bottom: 48 }, legend: shapes([["Inside the 80% range", "circle"], ["Outside", "diamond"]]),
      tooltip: { formatter: (p) => { const [x, y] = values(p); return tip(`Forecast ${whole.format(x)}`, [{ value: whole.format(x - y), label: "actual pickups" }, { value: signed(y, whole.format), label: "error" }]); } },
      xAxis: axis({ type: "value", name: "Forecast pickups", nameLocation: "middle", nameGap: 30, splitLine: { show: false }, axisLine: { onZero: false, lineStyle: { color: c.axis } } }),
      yAxis: valueAxis("Forecast minus actual"),
      series: [
        { name: "Inside the 80% range", type: "scatter", symbolSize: 7, itemStyle: { color: token("base"), opacity: 0.55 }, data: part(1) },
        { name: "Outside", type: "scatter", symbol: "diamond", symbolSize: 11, itemStyle: { color: c.model, borderColor: c.surface, borderWidth: 1 }, data: part(0),
          markLine: { silent: true, symbol: "none", label: { show: false }, lineStyle: { color: c.ink, type: "solid", width: 1 }, data: [{ yAxis: 0 }] } },
      ],
    } as Option;
  });
});
