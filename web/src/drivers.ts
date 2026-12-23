import type { Attribution, Eda, Zone } from "./data";
import { $, axisStyle, chart, color, hourLabel, MONTHS, one, options, sequential, signed, table, tip, two, whole } from "./ui";
import type { State } from "./main";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function driversView(state: State, data: Attribution, zones: Zone[]): () => void {
  const scope = $<HTMLSelectElement>("#drivers-scope"), { draw } = chart("#drivers");
  const labels = new Map(data.global.map((g) => [g.feature, g.label]));
  const groups = Object.entries(data.group_ablation), full = data.group_ablation["All features"];
  const cost = groups.filter(([name]) => name !== "All features" && name !== "Month").map(([name, rmse]) => ({ name, cost: rmse - full })).sort((a, b) => b.cost - a.cost);
  $("#drivers-text").textContent =
    `The bars show how strongly each input moves the 1-hour forecast (mean absolute SHAP value). As a separate check, the model was retrained without each group of inputs. Losing "${cost[0].name.toLowerCase()}" hurts most: October tuning error rises from ${two(full)} to ${two(full + cost[0].cost)}. ` +
    `Adding the calendar month makes it worse (${two(data.group_ablation.Month)}), because the model trains on January to September and every later month is a value it has never seen. Month is therefore left out.`;

  const update = () => {
    const chosen = scope.value || "global";
    options(scope, [["global", "All zones"], ["zone", `Selected zone: ${zones[state.zone - 1].name}`],
      ...data.local.map((l, i): [string, string] => [`local-${i}`, `One forecast: ${l.label}`])], chosen);
    if (chosen.startsWith("local-")) {
      const e = data.local[Number(chosen.slice(6))];
      $("#drivers-readout").textContent = `Predicted ${one(e.predicted)} pickups, actual ${whole.format(e.actual)}. The forecast starts at ${two(e.base)} and is multiplied by each factor in turn; smaller factors are not shown.`;
      const rows = e.contributions;
      bars(rows.map((r) => r.label), rows.map((r) => Math.log2(r.factor)), (i) => `×${two(rows[i].factor)}`, true);
      table($("#drivers-table"), e.label, ["Input", "Value", "Multiplies forecast by"], rows.map((r) => [r.label, r.value, `×${two(r.factor)}`]));
      return;
    }
    const local = chosen === "zone" ? data.by_zone[state.zone] : undefined;
    const rows = local
      ? data.by_zone_features.map((f, i) => ({ label: labels.get(f)!, importance: local[i] })).sort((a, b) => b.importance - a.importance)
      : data.global.slice(0, 12);
    $("#drivers-readout").textContent = chosen === "zone"
      ? local ? `Inputs that matter most in ${zones[state.zone - 1].name}.` : `${zones[state.zone - 1].name} has no sampled forecasts, so all zones are shown.`
      : `Strongest input overall: ${rows[0].label.toLowerCase()}.`;
    bars(rows.map((r) => r.label), rows.map((r) => r.importance), (i) => two(rows[i].importance), false);
    table($("#drivers-table"), "Mean absolute SHAP value, on the log scale of the forecast", ["Input", "Importance"], (local ? rows : data.global).map((r) => [r.label, two(r.importance)]));
  };
  function bars(names: string[], values: number[], text: (i: number) => string, both: boolean): void {
    draw({
      grid: { left: 4, right: 56, top: 4, bottom: 4, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
      tooltip: { trigger: "item", formatter: (p) => { const i = (p as { dataIndex: number }).dataIndex; return tip(names[i], [{ value: text(i), label: both ? "effect on this forecast" : "average effect" }]); } },
      xAxis: { type: "value", show: false, ...(both ? { min: -Math.max(...values.map(Math.abs)) * 1.15, max: Math.max(...values.map(Math.abs)) * 1.15 } : {}) },
      yAxis: { type: "category", inverse: true, data: names, ...axisStyle, axisLine: { show: false }, axisLabel: { color: color.ink, fontSize: 14, width: Math.min(230, 0.4 * $("#drivers").clientWidth), overflow: "break" } },
      series: [{ type: "bar", barMaxWidth: 20, data: values.map((v) => ({ value: v, itemStyle: { color: v < 0 ? "#c93233" : color.model, borderRadius: v < 0 ? [4, 0, 0, 4] : [0, 4, 4, 0] }, label: { position: v < 0 ? "left" : "right" } })) as never, label: { show: true, color: color.ink, fontSize: 13, formatter: (p) => text(p.dataIndex) } }],
    });
  }
  scope.addEventListener("change", update);
  return update;
}

export function edaView(data: Eda): void {
  // Weekly rhythm
  const cells = data.hour_by_weekday.flatMap((row, d) => row.map((v, h) => [h, d, v]));
  const peak = cells.reduce((a, b) => (b[2] > a[2] ? b : a)), low = cells.reduce((a, b) => (b[2] < a[2] ? b : a));
  $("#rhythm-text").textContent = `Average citywide pickups range from ${whole.format(low[2])} (${DAYS[low[1]]} ${hourLabel(low[0])}) to ${whole.format(peak[2])} (${DAYS[peak[1]]} ${hourLabel(peak[0])}). Ten zones hold ${whole.format(data.concentration.top_10_share)}% of all pickups, and Manhattan holds ${whole.format(data.boroughs.Manhattan)}%.`;
  chart("#rhythm").draw({
    grid: { left: 40, right: 4, top: 4, bottom: 70 },
    tooltip: { trigger: "item", formatter: (p) => { const [h, d, v] = (p as unknown as { value: number[] }).value; return tip(`${DAYS[d]} ${hourLabel(h)}`, [{ value: whole.format(v), label: "pickups on average" }]); } },
    xAxis: { type: "category", data: Array.from({ length: 24 }, (_, h) => hourLabel(h)), ...axisStyle },
    yAxis: { type: "category", inverse: true, data: DAYS, ...axisStyle },
    visualMap: { min: 0, max: peak[2], orient: "horizontal", left: 40, bottom: 0, itemHeight: 160, itemWidth: 12, text: [whole.format(peak[2]), "0"], textStyle: { color: color.ink, fontSize: 13 }, inRange: { color: sequential } },
    series: [{ type: "heatmap", data: cells, itemStyle: { borderColor: "#fff", borderWidth: 1.5 }, emphasis: { itemStyle: { borderColor: color.ink } } }],
  });
  table($("#rhythm-table"), "Average citywide pickups", ["Hour", ...DAYS], Array.from({ length: 24 }, (_, h) => [hourLabel(h), ...data.hour_by_weekday.map((row) => whole.format(row[h]))]));

  // Corrected months against the original cleaning
  const m = data.monthly, change = (a: number[]) => 100 * (a[11] / a[10] - 1);
  $("#monthly-text").textContent = `From November to December the original rules show daily pickups changing by ${signed(change(m.old_cleaning_per_day))}%. The corrected change is ${signed(change(m.pickups_per_day))}%. The old rules deleted app-booked trips with negative fares, a recording quirk that stopped in December.`;
  const line = (name: string, stroke: string, values: number[]) => ({ name, type: "line" as const, data: values, symbol: "circle", symbolSize: 8, lineStyle: { width: 2, color: stroke }, itemStyle: { color: stroke, borderColor: "#fff", borderWidth: 2 } });
  chart("#monthly").draw({
    grid: { left: 4, right: 12, top: 44, bottom: 4, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
    legend: { top: 0, left: 0, itemGap: 22, textStyle: { color: color.ink, fontSize: 14 }, selectedMode: false },
    tooltip: { trigger: "axis", formatter: (p) => { const i = (p as { dataIndex: number }[])[0].dataIndex; return tip(`${MONTHS[i]}, pickups per day`, [{ color: color.model, value: whole.format(m.pickups_per_day[i]), label: "corrected" }, { color: color.naive, value: whole.format(m.old_cleaning_per_day[i]), label: "original cleaning" }]); } },
    xAxis: { type: "category", data: MONTHS, ...axisStyle },
    // Starts above zero on purpose: these are lines, and the gap between them is the subject.
    yAxis: { type: "value", min: 90000, axisLabel: { color: color.soft, fontSize: 13, formatter: (v: number) => `${v / 1000}K` }, splitLine: axisStyle.splitLine },
    series: [line("Corrected", color.model, m.pickups_per_day), line("Original cleaning", color.naive, m.old_cleaning_per_day)],
  });
  table($("#monthly-table"), "Average pickups per day", ["Month", "Raw records", "Corrected", "Original cleaning"], m.month.map((k, i) => [MONTHS[k - 1], whole.format(m.raw_per_day[i]), whole.format(m.pickups_per_day[i]), whole.format(m.old_cleaning_per_day[i])]));

  // Distributions of valid trips
  const measure = $<HTMLSelectElement>("#distribution-measure"), distribution = chart("#distribution");
  const UNIT = { miles: "miles", minutes: "minutes", mph: "mph" };
  const drawDistribution = () => {
    const key = measure.value as keyof typeof UNIT, d = data.distributions[key], unit = UNIT[key], p = d.percentiles;
    const bin = (i: number) => (i === 39 ? `${d.edges[i]}+` : `${d.edges[i]}–${d.edges[i + 1]}`);
    $("#distribution-readout").textContent = `Half of valid trips fall between ${p.p25} and ${p.p75} ${unit}. The median is ${p.p50} and 1 in 100 exceeds ${p.p99}.`;
    distribution.draw({
      grid: { left: 4, right: 12, top: 10, bottom: 24, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
      tooltip: { trigger: "item", formatter: (q) => { const i = (q as { dataIndex: number }).dataIndex; return tip(`${bin(i)} ${unit}`, [{ value: `${two(d.share[i])}%`, label: "of valid trips" }]); } },
      xAxis: { type: "category", data: d.share.map((_, i) => String(d.edges[i])), name: unit, nameLocation: "middle", nameGap: 28, ...axisStyle },
      yAxis: { type: "value", ...axisStyle, axisLine: { show: false }, axisLabel: { color: color.soft, fontSize: 13, formatter: "{value}%" } },
      series: [{ type: "bar", barCategoryGap: 2, data: d.share, itemStyle: { color: color.model, borderRadius: [3, 3, 0, 0] } }],
    });
    table($("#distribution-table"), "Percentiles of valid trips", ["Percentile", unit], Object.entries(p).map(([k, v]) => [k.slice(1), v]));
  };
  measure.addEventListener("change", drawDistribution);
  drawDistribution();

  table($("#tests-table"), "Daily citywide pickups, with p-values adjusted for running four tests", ["Question", "Compared", "Median", "Effect", "Adjusted p"],
    data.tests.map((t) => [t.question, t.groups.join(" vs "), t.medians.map((v) => whole.format(v)).join(" vs "), signed(t.effect, two), t.p_holm]));
}
