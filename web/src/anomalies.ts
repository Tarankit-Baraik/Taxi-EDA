import type { Anomalies } from "./data";
import { $, axisStyle, chart, color, hourLabel, MONTHS, one, options, table, tip, two, whole } from "./ui";

const REASON: Record<string, string> = {
  valid: "Valid", refund_twin: "Refund copy of another trip", no_movement: "No distance and under a minute",
  missing_duration: "No drop-off time", missing_distance: "No distance recorded", gps_jump: "Over 100 miles",
  impossible_speed: "Faster than 80 mph", meter_left_on: "Longer than 4 hours", negative_fare: "Negative fare",
  extreme_fare: "Zero fare or over $500", meter_mismatch: "Fare does not match the meter",
  route_distance: "Unusual distance for the route", route_time: "Unusual time for the route",
};
const CLASSES = [
  { name: "Valid", fill: color.model },
  { name: "Real pickup, bad details", fill: color.naive },
  { name: "Not a trip", fill: color.third },
];
const KIND: Record<string, string> = {
  distance_loss: "Lost distance", gps_jump: "GPS jump", impossible_speed: "Impossible speed", meter_tampering: "Inflated fare",
};

export function anomalyView(data: Anomalies): void {
  const cls = data.class_of_reason, total = data.total_records;
  const inClass = (counts: number[], c: number) => counts.reduce((a, n, r) => a + (cls[r] === c ? n : 0), 0);
  const share = (n: number, of = total) => (100 * n) / of;
  $("#anomaly-text").textContent =
    `${one(share(total - data.by_reason[0]))}% of ${whole.format(total)} records fail a check. Most are real pickups with a broken distance, time or fare ` +
    `(${one(share(inClass(data.by_reason, 1)))}%), so they still count as demand. Only ${one(share(inClass(data.by_reason, 2)))}% are not trips at all. Flags mean "suspected": the source has no confirmed fraud labels.`;

  // Scatter
  const axes = $<HTMLSelectElement>("#scatter-axes"), reason = $<HTMLSelectElement>("#scatter-reason");
  const showValid = $<HTMLInputElement>("#scatter-valid"), showFlagged = $<HTMLInputElement>("#scatter-flagged");
  options(reason, [["all", "All reasons"], ...data.reasons.slice(1).map((r, i): [string, string] => [String(i + 1), REASON[r]])]);
  const scatter = chart("#scatter"), s = data.scatter;
  const drawScatter = () => {
    const fare = axes.value === "fare";
    const visible = s.reason.map((r, i) => ({ r, i })).filter(({ r }) =>
      r === 0 ? showValid.checked : showFlagged.checked && (reason.value === "all" || Number(reason.value) === r));
    $("#scatter-readout").textContent = `${whole.format(visible.length)} sampled records shown. Flagged records are oversampled so that rare problems are visible.`;
    const x = fare ? { name: "Distance (miles)", v: s.miles } : { name: "Distance (miles)", v: s.miles };
    const y = fare ? { name: "Fare ($)", v: s.fare } : { name: "Duration (minutes)", v: s.minutes };
    scatter.draw({
      grid: { left: 56, right: 16, top: 48, bottom: 48 },
      legend: { top: 0, left: 0, itemGap: 22, textStyle: { color: color.ink, fontSize: 14 }, selectedMode: false },
      tooltip: { trigger: "item", formatter: (p) => {
        const i = (p as unknown as { value: number[] }).value[2];
        return tip(REASON[data.reasons[s.reason[i]]], [
          { value: `${two(s.miles[i])} mi`, label: "distance" }, { value: `${one(s.minutes[i])} min`, label: "duration" },
          { value: `$${two(s.fare[i])}`, label: "fare" }, { value: data.zones[s.zone[i]], label: `in ${MONTHS[s.month[i] - 1]}` },
        ]);
      } },
      xAxis: { type: "value", name: x.name, nameLocation: "middle", nameGap: 30, ...axisStyle },
      yAxis: { type: "value", name: y.name, nameLocation: "middle", nameGap: 42, ...axisStyle, axisLine: { show: false } },
      series: CLASSES.map((c, k) => ({
        name: c.name, type: "scatter" as const, symbolSize: 8, itemStyle: { color: c.fill, opacity: 0.6, borderColor: "#fff", borderWidth: 0.5 },
        data: visible.filter(({ r }) => cls[r] === k).map(({ i }) => [x.v[i], y.v[i], i]),
      })).filter((serie) => serie.data.length),
    });
  };
  for (const control of [axes, reason, showValid, showFlagged]) control.addEventListener("change", drawScatter);
  drawScatter();

  // Rate over time
  const by = $<HTMLSelectElement>("#rate-by"), rate = chart("#rate");
  const drawRate = () => {
    const monthly = by.value === "month", groups = monthly ? data.by_month : data.by_hour;
    const label = (i: number) => (monthly ? MONTHS[i] : hourLabel(i));
    const value = (counts: number[], c: number) => share(inClass(counts, c), counts.reduce((a, b) => a + b, 0));
    rate.draw({
      grid: { left: 4, right: 12, top: 44, bottom: 4, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
      legend: { top: 0, left: 0, itemGap: 22, textStyle: { color: color.ink, fontSize: 14 }, selectedMode: false },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, formatter: (p) => {
        const i = (p as { dataIndex: number }[])[0].dataIndex;
        return tip(label(i), [1, 2].map((c) => ({ color: CLASSES[c].fill, value: `${one(value(groups[i], c))}%`, label: CLASSES[c].name.toLowerCase() })));
      } },
      xAxis: { type: "category", data: groups.map((_, i) => label(i)), ...axisStyle },
      yAxis: { type: "value", ...axisStyle, axisLine: { show: false }, axisLabel: { color: color.soft, fontSize: 13, formatter: "{value}%" } },
      series: [1, 2].map((c) => ({
        name: CLASSES[c].name, type: "bar" as const, stack: "flags", barMaxWidth: 24,
        itemStyle: { color: CLASSES[c].fill, borderColor: "#fff", borderWidth: 1, borderRadius: c === 2 ? [4, 4, 0, 0] : 0 },
        data: groups.map((g) => value(g, c)),
      })),
    });
  };
  by.addEventListener("change", drawRate);
  drawRate();
  table($("#reason-table"), "Every record falls in one row; the first failed check decides", ["Result", "Counts as demand", "Records", "Share"],
    data.reasons.map((r, i) => [REASON[r], cls[i] === 2 ? "No" : "Yes", whole.format(data.by_reason[i]), `${two(share(data.by_reason[i]))}%`]));

  // Detector quality
  const [old] = data.detector_benchmark, best = data.detector_benchmark.at(-1)!;
  const jfk = data.zone_flag_rates[0];
  $("#detector-text").textContent =
    `Known errors were planted in 2% of clean trips to see which method finds them. The new detector finds ${whole.format(100 * best.recall)}% while flagging ${one(best.flagged_pct)}% of trips. ` +
    `The original citywide rule finds ${whole.format(100 * old.recall)}% and flags ${one(old.flagged_pct)}%, including ${whole.format(jfk.old_rule_pct)}% of trips from JFK simply because they are long. The new detector compares each trip with its own route and flags ${one(jfk.new_detector_pct)}% there.`;
  const kinds = Object.keys(best.recall_by_kind);
  table($("#detector-table"), "Share of planted errors found", ["Method", "Trips flagged", "Precision", "All", ...kinds.map((k) => KIND[k])],
    data.detector_benchmark.map((m) => [m.method, `${one(m.flagged_pct)}%`, `${whole.format(100 * m.precision)}%`, `${whole.format(100 * m.recall)}%`, ...kinds.map((k) => `${whole.format(100 * m.recall_by_kind[k])}%`)]));
  table($("#zone-rate-table"), "Trips flagged by pickup zone", ["Zone", "Old rule", "New detector"],
    data.zone_flag_rates.map((z) => [z.zone, `${one(z.old_rule_pct)}%`, `${one(z.new_detector_pct)}%`]));

  const f = data.fare_check, r2 = f.fare_distance_r2;
  $("#fare-text").textContent =
    `A fare model fitted on raw trips misses by $${two(f.models.raw.mae)} on average. The same model fitted on filtered trips misses by $${two(f.models.filtered.mae)}, on the same ${whole.format(f.holdout_trips)} November–December trips. ` +
    `The original analysis reported that distance explains 1.1% of fares. A few impossible records caused that: with them removed, distance explains ${whole.format(100 * r2.filtered)}%.`;
  const arms = { raw: "Raw records", old_rules: "Original cleaning rules", filtered: "New detector" } as const;
  table($("#fare-table"), "Fare model: fare from distance and time", ["Trained on", "Average miss", "Typical miss", "Within $5", "Fare variance explained by distance"],
    (Object.keys(arms) as (keyof typeof arms)[]).map((k) => [arms[k], `$${two(f.models[k].mae)}`, `$${two(f.models[k].median_error)}`, `${whole.format(f.models[k].within_5_dollars_pct)}%`, `${one(100 * r2[k])}%`]));
}
