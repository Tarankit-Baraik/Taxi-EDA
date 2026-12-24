import type { Arm, Backtest, Benchmark, ErrorHeatmap, MetricKey } from "./data";
import { $, axisStyle, chart, color, diverging, hourLabel, MONTHS, one, options, sequential, signed, table, tip, two } from "./ui";
import type { State } from "./main";

const ARMS: Record<Arm, string> = {
  naive: "Last week's value",
  raw: "Model, raw data",
  strict: "Model, all flags removed",
  count_aware: "Model, real pickups kept",
};
const arms = Object.keys(ARMS) as Arm[];
const METRIC: Record<MetricKey, string> = { rmse: "RMSE", mae: "MAE", wape: "WAPE", smape: "sMAPE", bias_pct: "Bias" };

export function benchmarkView(data: Benchmark): void {
  const metric = $<HTMLSelectElement>("#benchmark-metric"), target = $<HTMLSelectElement>("#benchmark-target");
  const { draw } = chart("#benchmark");
  const d = data.differences, drop = 100 * (1 - data.arms.count_aware.rmse / data.arms.naive.rmse);
  const verdict = (i: { diff: number; low: number; high: number }) =>
    `${i.high < 0 ? "lowers" : i.low > 0 ? "raises" : "does not clearly change"} RMSE (${signed(i.diff, two)} trips, 95% interval ${signed(i.low, two)} to ${signed(i.high, two)})`;
  const raw = data.arms_vs_all_records;
  $("#benchmark-text").textContent =
    `The model cuts RMSE by ${one(drop)}% compared with repeating last week. Cleaning is less simple. Removing every flagged record ${verdict(d.strict_vs_raw.rmse)}, ` +
    `because many flagged records are real pickups with a broken distance or fare. Keeping those pickups and removing only refunds and records with no movement ${verdict(d.count_aware_vs_raw.rmse)}. ` +
    `That last gain depends on what counts as the truth: scored against every raw record, the two models are at ${two(raw.count_aware.rmse)} and ${two(raw.raw.rmse)}. Light cleaning is close to neutral for forecasting.`;

  const update = () => {
    const key = metric.value as MetricKey, scores = data[target.value as "arms" | "arms_vs_all_records"];
    const unit = key === "wape" || key === "smape" ? "%" : "";
    draw({
      grid: { left: 4, right: 60, top: 8, bottom: 30, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
      tooltip: { trigger: "item", formatter: (p) => { const i = (p as { dataIndex: number }).dataIndex; return tip(ARMS[arms[i]], [{ value: two(scores[arms[i]][key]) + unit, label: METRIC[key] }]); } },
      xAxis: { type: "value", ...axisStyle, axisLine: { show: false } },
      yAxis: { type: "category", inverse: true, data: arms.map((a) => ARMS[a]), ...axisStyle, axisLabel: { color: color.ink, fontSize: 14 } },
      series: [{
        type: "bar", barMaxWidth: 24, itemStyle: { borderRadius: [0, 4, 4, 0] },
        data: arms.map((a) => ({ value: scores[a][key], itemStyle: { color: a === "naive" ? color.naive : color.model } })),
        label: { show: true, position: "right", color: color.ink, fontSize: 14, formatter: (p) => two(p.value as number) + unit },
      }],
    });
  };
  const show = (m: Benchmark["arms"]["naive"]) => [two(m.rmse), two(m.mae), `${one(m.wape)}%`, `${one(m.smape)}%`, `${signed(m.bias_pct)}%`];
  table($("#benchmark-table"), "November–December test, forecasts made 1 hour ahead, scored against corrected pickups",
    ["Forecast", "RMSE", "MAE", "WAPE", "sMAPE", "Bias"], arms.map((a) => [ARMS[a], ...show(data.arms[a])]));

  const segment = (name: string) => data.segments.find((s) => s.name === name)!;
  const christmas = segment("Christmas Day"), quiet = data.segments.find((s) => s.name.startsWith("Quiet"))!, busy = data.segments.find((s) => s.name.startsWith("Busy"))!;
  $("#segments-text").textContent =
    `Error is ${one(busy.h1.wape)}% of trips in busy zones and ${one(quiet.h1.wape)}% in quiet ones, where a single trip is a large share. ` +
    `On Christmas Day last week's value is off by ${one(christmas.naive.wape)}% and the 1-hour forecast by ${one(christmas.h1.wape)}%. ` +
    `If as many taxis as trips were placed by each forecast, ${one(data.unserved_pct.naive)}% of trips would go unserved using last week's value, ${one(data.unserved_pct.h24)}% using the 24-hour forecast and ${one(data.unserved_pct.h1)}% using the 1-hour forecast.`;
  table($("#segments-table"), "Error as a share of trips (WAPE)", ["Segment", "Last week's value", "24 hours ahead", "1 hour ahead"],
    [["All zones and hours", data.horizons] as const, ...data.segments.map((s) => [s.name, s] as const)]
      .map(([name, s]) => [name, `${one(s.naive.wape)}%`, `${one(s.h24.wape)}%`, `${one(s.h1.wape)}%`]));

  metric.addEventListener("change", update);
  target.addEventListener("change", update);
  update();
}

export function backtestView(state: State, data: Backtest): () => void {
  const { draw } = chart("#backtest");
  return () => {
    const rows = data[state.horizon], names = rows.map((r) => MONTHS[r.month - 1]);
    const last = rows.filter((r) => r.frozen);
    $("#backtest-text").textContent =
      "Each month is forecast by a model trained only on the months before it. For November and December, the table also shows the model that stopped learning in September: " +
      last.map((r) => `${MONTHS[r.month - 1]} WAPE is ${one(r.frozen!.wape)}% without retraining and ${one(r.retrained.wape)}% with it`).join(", and ") + ".";
    const line = (name: string, stroke: string, values: number[]) => ({
      name, type: "line" as const, symbol: "circle", symbolSize: 8, data: values,
      lineStyle: { width: 2, color: stroke }, itemStyle: { color: stroke, borderColor: "#fff", borderWidth: 2 },
    });
    draw({
      grid: { left: 4, right: 12, top: 44, bottom: 4, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
      legend: { top: 0, left: 0, itemGap: 22, textStyle: { color: color.ink, fontSize: 14 }, selectedMode: false },
      tooltip: { trigger: "axis", formatter: (p) => {
        const r = rows[(p as { dataIndex: number }[])[0].dataIndex];
        return tip(`${MONTHS[r.month - 1]}, WAPE`, [
          { color: color.naive, value: `${one(r.naive.wape)}%`, label: "last week's value" },
          { color: color.model, value: `${one(r.retrained.wape)}%`, label: "model, retrained monthly" },
          ...(r.frozen ? [{ value: `${one(r.frozen.wape)}%`, label: "model, trained to September" }] : []),
        ]);
      } },
      xAxis: { type: "category", data: names, ...axisStyle },
      yAxis: { type: "value", min: 0, axisLabel: { color: color.soft, fontSize: 13, formatter: "{value}%" }, splitLine: axisStyle.splitLine },
      series: [line("Last week's value", color.naive, rows.map((r) => r.naive.wape)), line("Model, retrained monthly", color.model, rows.map((r) => r.retrained.wape))],
    });
    table($("#backtest-table"), "Error as a share of trips (WAPE) by month", ["Month", "Last week's value", "Retrained monthly", "Trained to September"],
      rows.map((r) => [MONTHS[r.month - 1], `${one(r.naive.wape)}%`, `${one(r.retrained.wape)}%`, r.frozen ? `${one(r.frozen.wape)}%` : null]));
  };
}

export function heatmapView(state: State, data: ErrorHeatmap): () => void {
  const area = $<HTMLSelectElement>("#heatmap-area"), measure = $<HTMLSelectElement>("#heatmap-measure");
  const { draw } = chart("#heatmap");
  options(area, Object.keys(data.horizons.h1).map((k) => [k, k]));
  const update = () => {
    const bias = measure.value === "bias_pct", cells = data.horizons[state.horizon][area.value][measure.value as "bias_pct" | "wape"];
    const flat = cells.flatMap((row, d) => row.map((value, h) => ({ d, h, value })));
    const extreme = flat.reduce((a, b) => (Math.abs(b.value) > Math.abs(a.value) ? b : a));
    const format = (v: number) => (bias ? `${signed(v)}%` : `${one(v)}%`);
    const slot = (c: { d: number; h: number }) => `${data.weekdays[c.d]} ${hourLabel(c.h)}`;
    $("#heatmap-readout").textContent = bias
      ? `Largest lean: ${slot(extreme)}, ${format(extreme.value)} of pickups. Red means too many predicted, blue too few.`
      : `Largest error: ${slot(extreme)}, ${format(extreme.value)} of pickups.`;
    const limit = bias ? 20 : Math.max(20, Math.ceil(Math.max(...flat.map((c) => c.value)) / 10) * 10);
    draw({
      grid: { left: 44, right: 8, top: 8, bottom: 84 },
      tooltip: { trigger: "item", formatter: (p) => { const [h, d, v] = (p as unknown as { value: number[] }).value; return tip(slot({ d, h }), [{ value: format(v), label: bias ? "prediction minus actual" : "WAPE" }]); } },
      xAxis: { type: "category", data: Array.from({ length: 24 }, (_, h) => hourLabel(h)), ...axisStyle },
      yAxis: { type: "category", inverse: true, data: data.weekdays, ...axisStyle },
      visualMap: { min: bias ? -limit : 0, max: limit, calculable: false, orient: "horizontal", left: 0, bottom: 4, itemHeight: 110, itemWidth: 12, text: bias ? [`+${limit}% or more`, `−${limit}% or less`] : [`${limit}%`, "0%"], textStyle: { color: color.ink, fontSize: 13 }, inRange: { color: bias ? diverging : sequential } },
      series: [{ type: "heatmap", data: flat.map((c) => [c.h, c.d, c.value]), itemStyle: { borderColor: "#fff", borderWidth: 2 }, emphasis: { itemStyle: { borderColor: color.ink } } }],
    });
    table($("#heatmap-table"), bias ? "Prediction minus actual, % of pickups" : "WAPE, % of pickups", ["Hour", ...data.weekdays],
      Array.from({ length: 24 }, (_, h) => [hourLabel(h), ...cells.map((row) => format(row[h]))]));
  };
  area.addEventListener("change", update);
  measure.addEventListener("change", update);
  return update;
}
