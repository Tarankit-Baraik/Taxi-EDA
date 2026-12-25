import { axis, chart, colors, fade, HOURS, hourLines, indexOf, legend, type Option, shapes, valueAxis, values } from "./chart";
import { type Anomalies, type Economy, type Eda, type Flows, load } from "./data";
import { $, bars, checked, el, facts, hourLabel, MONTHS, one, options, segments, signed, start, table, tip, two, whenNear, whole } from "./ui";

const REASON: Record<string, string> = {
  valid: "Valid", refund_twin: "Refund copy of another trip", no_movement: "No distance and under a minute",
  missing_duration: "No drop-off time", missing_distance: "No distance recorded", gps_jump: "Over 100 miles",
  impossible_speed: "Faster than 80 mph", meter_left_on: "Longer than 4 hours", negative_fare: "Negative fare",
  extreme_fare: "Zero fare or over $500", meter_mismatch: "Fare does not match the meter",
  route_distance: "Unusual distance for the route", route_time: "Unusual time for the route",
};
const KIND: Record<string, string> = {
  distance_loss: "Lost distance", gps_jump: "GPS jump", impossible_speed: "Impossible speed", meter_tampering: "Inflated fare",
};
const CLASSES = ["Valid", "Real pickup, bad details", "Not a trip"], SHAPE = ["circle", "diamond", "triangle"];
const fills = () => { const c = colors(); return [c.base, c.model, c.ink]; };
const percent = (n: number) => `${whole.format(100 * n)}%`;
const records = load<Anomalies>("anomalies.json");
const inClass = (a: Anomalies, counts: number[], c: number) => counts.reduce((sum, n, r) => sum + (a.class_of_reason[r] === c ? n : 0), 0);

/** Draw each percentage of a table as a bar behind its number. */
const shade = (target: string) => {
  for (const cell of $(target).querySelectorAll("td")) cell.style.setProperty("--share", String(parseFloat(cell.textContent!) / 100));
};

void start("#kpis", async () => {
  const a = await records, share = (n: number) => `${one((100 * n) / a.total_records)}%`;
  facts("#kpis", [
    [`${one(a.total_records / 1e6)} million`, "records checked"],
    [share(a.total_records - a.by_reason[0]), "fail at least one check"],
    [share(inClass(a, a.by_reason, 1)), "are real pickups with bad details"],
    [share(inClass(a, a.by_reason, 2)), "are not trips at all"],
  ]);
  const rows = a.reasons.map((r, i) => ({ r, i, n: a.by_reason[i] })).slice(1).sort((x, y) => y.n - x.n);
  $("#reasons-bars").replaceChildren(bars("Share of all records, by first failed check", rows.map(({ r, i, n }) => ({ label: REASON[r], value: n, text: `${two((100 * n) / a.total_records)}%`, dark: a.class_of_reason[i] === 2 }))));
  table($("#reasons-table"), "Every record falls in one row, and the first failed check decides", ["Result", "Counts as demand", "Records", "Share"],
    a.reasons.map((r, i) => [REASON[r], a.class_of_reason[i] === 2 ? "No" : "Yes", whole.format(a.by_reason[i]), `${two((100 * a.by_reason[i]) / a.total_records)}%`]));
});

whenNear("#receipt", async () => {
  const [{ receipt: r, congestion_fee_pct: zone }, { meter_formula: m }] = await Promise.all([load<Economy>("economy.json"), records]);
  $("#receipt-text").textContent =
    `The average rider who pays by card travels ${one(r.miles)} miles in ${whole.format(r.minutes)} minutes. The fare itself is only ${whole.format((100 * r.lines[0][1]) / r.total)}% of the bill. The tip, the tolls and the city take the rest.`;
  $("#receipt-more").textContent = `Behind the fare sits a simple rule, read back from the records: $${two(m.base)} to start, $${two(m.per_mile)} a mile and $${two(m.per_minute)} a minute. ${whole.format(zone)}% of rides also pay the new fee for Manhattan’s busiest streets.`;
  $("#paper").append(...[...r.lines, ["Total", r.total] as const].map(([name, dollars]) => el("div", {}, el("dt", {}, name), el("dd", {}, `$${two(dollars)}`))));
});

whenNear("#phone", async () => {
  const { app_pct: app } = await load<Flows>("flows.json"), top = app.hour.indexOf(Math.max(...app.hour)), low = app.hour.indexOf(Math.min(...app.hour));
  $("#phone-text").textContent =
    `In January ${whole.format(app.month[0])}% of pickups were booked in an app at a price agreed up front. By December it was ${whole.format(app.month[11])}%. At ${hourLabel(top)}, when few cabs cruise past, they are ${whole.format(app.hour[top])}% of all rides, and at ${hourLabel(low)} only ${whole.format(app.hour[low])}%.`;
  const percentLabel = { axisLabel: { color: colors().soft, fontSize: 13, formatter: "{value}%" } };
  chart("#phone-months", () => ({
    grid: { left: 40, right: 8, top: 34, bottom: 26 },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, formatter: (p) => { const i = indexOf(p); return tip(MONTHS[i], [{ value: `${one(app.month[i])}%`, label: "of pickups booked in an app" }]); } },
    xAxis: axis({ type: "category", data: MONTHS }), yAxis: valueAxis("Share of pickups", percentLabel),
    series: [{ type: "bar", barMaxWidth: 34, data: app.month, itemStyle: { color: fade(), borderRadius: [4, 4, 0, 0] } }],
  }) as Option);
  chart("#phone-hours", () => hourLines("Share of pickups", [{ name: "App", data: app.hour, color: colors().model }], (v) => `${one(v)}%`, "of pickups booked in an app", { min: 0, ...percentLabel }, fade()));
});

whenNear("#look", async () => {
  const a = await records, s = a.scatter, reason = $<HTMLSelectElement>("#reason"), showValid = $<HTMLInputElement>("#show-valid");
  options(reason, [["0", "All reasons"], ...a.reasons.slice(1).map((r, i): [string, string] => [String(i + 1), REASON[r]])]);
  const shown = () => s.reason.flatMap((r, i) => ((r === 0 ? showValid.checked : reason.value === "0" || Number(reason.value) === r) ? [i] : []));
  const view = chart("#look-chart", () => {
    const fare = checked("against") === "fare", y = fare ? s.fare : s.minutes, at = shown(), c = colors();
    return {
      grid: { left: 46, right: 16, top: 62, bottom: 48 }, legend: shapes(CLASSES.map((name, k) => [name, SHAPE[k]])),
      tooltip: { formatter: (p) => {
        const i = values(p)[2];
        return tip(REASON[a.reasons[s.reason[i]]], [
          { value: `${two(s.miles[i])} miles`, label: `in ${one(s.minutes[i])} minutes` }, { value: `$${two(s.fare[i])}`, label: "fare" },
          { value: a.zones[s.zone[i]], label: `in ${MONTHS[s.month[i] - 1]}` },
        ]);
      } },
      xAxis: axis({ type: "value", name: "Distance in miles", nameLocation: "middle", nameGap: 30, splitLine: { show: false }, axisLine: { onZero: false, lineStyle: { color: c.axis } } }),
      yAxis: valueAxis(fare ? "Fare in dollars" : "Duration in minutes"),
      series: CLASSES.map((name, k) => ({
        name, type: "scatter", symbol: SHAPE[k], symbolSize: k ? 9 : 6, z: k + 2, itemStyle: { color: fills()[k], opacity: k ? 0.75 : 0.5, borderColor: c.surface, borderWidth: 0.5 },
        data: at.filter((i) => a.class_of_reason[s.reason[i]] === k).map((i) => [s.miles[i], y[i], i]),
      })),
    } as Option;
  });
  const update = () => {
    $("#look-text").textContent = `${whole.format(shown().length)} sampled records. Broken ones are sampled more often, so that rare faults show up. Another ${whole.format(s.not_shown)} are so far off that they lie outside the picture.`;
    view.draw();
  };
  $("#look form").addEventListener("change", update);
  update();
});

whenNear("#when", async () => {
  const a = await records, now = () => (checked("by") === "0" ? { groups: a.by_month, labels: MONTHS } : { groups: a.by_hour, labels: HOURS });
  const rate = (counts: number[], c: number) => (100 * inClass(a, counts, c)) / counts.reduce((x, y) => x + y, 0);
  segments("#by", "by", ["By month", "By hour"], () => update());
  const view = chart("#when-chart", () => {
    const { groups, labels } = now(), c = colors(), fill = fills();
    return {
      grid: { left: 40, right: 12, top: 62, bottom: 26 }, legend: legend(CLASSES.slice(1), { itemHeight: 12, itemWidth: 12 }),
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, formatter: (p) => { const i = indexOf(p); return tip(labels[i], [1, 2].map((k) => ({ color: fill[k], value: `${one(rate(groups[i], k))}%`, label: CLASSES[k].toLowerCase() }))); } },
      xAxis: axis({ type: "category", data: labels }), yAxis: valueAxis("Share of records", { axisLabel: { color: c.soft, fontSize: 13, formatter: "{value}%" } }),
      series: [1, 2].map((k) => ({ name: CLASSES[k], type: "bar", stack: "all", barMaxWidth: 40, data: groups.map((g) => rate(g, k)), itemStyle: { color: fill[k], borderColor: c.surface, borderWidth: 1, borderRadius: k === 2 ? [4, 4, 0, 0] : 0 } })),
    } as Option;
  });
  const update = () => {
    const { groups, labels } = now(), all = groups.map((g) => 100 * (1 - g[0] / g.reduce((x, y) => x + y, 0))), top = all.indexOf(Math.max(...all)), low = all.indexOf(Math.min(...all));
    $("#when-text").textContent = `Highest: ${labels[top]} with ${one(all[top])}% of records. Lowest: ${labels[low]} with ${one(all[low])}%.`;
    table($("#when-table"), "Share of records that fail a check", [checked("by") === "0" ? "Month" : "Hour", ...CLASSES.slice(1)], groups.map((g, i) => [labels[i], `${one(rate(g, 1))}%`, `${one(rate(g, 2))}%`]));
    view.draw();
  };
  update();
});

whenNear("#rebound", async () => {
  const { monthly: m } = await load<Eda>("eda.json"), change = (row: number[]) => signed(100 * (row[11] / row[10] - 1));
  $("#rebound-text").textContent =
    `Deleting every negative fare seems sensible. But many were real app-booked rides, spoiled by a recording fault that vanished in December. Delete them and December leaps ${change(m.old_cleaning_per_day)}% over November. The true change is ${change(m.pickups_per_day)}%.`;
  chart("#rebound-chart", () => {
    const c = colors(), rows = [["Corrected", m.pickups_per_day, c.model, "circle"], ["Original cleaning", m.old_cleaning_per_day, c.base, "rect"]] as const;
    return {
      grid: { left: 48, right: 16, top: 62, bottom: 26 }, legend: legend(rows.map((r) => r[0])),
      tooltip: { trigger: "axis", formatter: (p) => { const i = indexOf(p); return tip(MONTHS[i], rows.map(([name, row, color]) => ({ color, value: whole.format(row[i]), label: `a day, ${name.toLowerCase()}` }))); } },
      xAxis: axis({ type: "category", data: MONTHS }),
      // Starts above zero on purpose: these are lines, and the gap between them is the subject.
      yAxis: valueAxis("Pickups per day", { min: 90_000, axisLabel: { color: c.soft, fontSize: 13, formatter: (v: number) => `${v / 1000}K` } }),
      series: rows.map(([name, data, color, symbol]) => ({ name, type: "line", data, symbol, symbolSize: 9, lineStyle: { color, width: 2.5 }, itemStyle: { color, borderColor: c.surface, borderWidth: 1.5 } })),
    } as Option;
  });
  table($("#rebound-table"), "Average pickups per day", ["Month", "Raw records", "Corrected", "Original cleaning"], m.month.map((k, i) => [MONTHS[k - 1], ...[m.raw_per_day, m.pickups_per_day, m.old_cleaning_per_day].map((row) => whole.format(row[i]))]));
});

whenNear("#planted", async () => {
  const a = await records, [old] = a.detector_benchmark, best = a.detector_benchmark.at(-1)!, [jfk] = a.zone_flag_rates, kinds = Object.keys(best.recall_by_kind);
  $("#planted-text").textContent =
    `False readings were slipped into 2% of clean trips. The detector’s learned alarm may ring on only 1% of trips, so it has to choose well. It caught ${percent(best.recall)} of the lies and flagged ${one(best.flagged_pct)}% of trips in all. The simple citywide rule caught ${percent(old.recall)} and accused ${one(old.flagged_pct)}%.`;
  table($("#planted-table"), "Share of planted errors found", ["Method", "All kinds", ...kinds.map((k) => KIND[k]), "Correct flags", "Trips flagged"], a.detector_benchmark.map((m) => [m.method, percent(m.recall), ...kinds.map((k) => percent(m.recall_by_kind[k])), percent(m.precision), `${one(m.flagged_pct)}%`]));
  table($("#flags-table"), "Share of trips flagged", ["Pickup zone", "Original rule", "New detector"], a.zone_flag_rates.map((z) => [z.zone, `${one(z.old_rule_pct)}%`, `${one(z.new_detector_pct)}%`]));
  shade("#planted-table"); shade("#flags-table");
  $("#planted-note").textContent = `The simple rule called ${whole.format(jfk.old_rule_pct)}% of trips from JFK errors, only because they are long. The detector compares each trip with others on the same route.`;

  const { models, fare_distance_r2: r2, holdout_trips } = a.fare_check, arms = { raw: "Raw records", old_rules: "Original cleaning", filtered: "New detector" } as const, keys = Object.keys(arms) as (keyof typeof arms)[];
  $("#fares-text").textContent =
    `Teach a model to price a ride from raw records and it misses by $${two(models.raw.mae)}. From clean ones, by $${two(models.filtered.mae)}. Distance alone explains ${percent(r2.filtered)} of clean fares and almost none of the raw ones, because a few impossible records drown out the rest. One claims a ride of ${whole.format(a.largest.miles)} miles, another a fare of $${whole.format(a.largest.fare)}.`;
  $("#fares-bars").replaceChildren(
    bars("Average miss in dollars", keys.map((k) => ({ label: arms[k], value: models[k].mae, text: `$${two(models[k].mae)}`, dark: k !== "filtered" }))),
    bars("Fares predicted within $5", keys.map((k) => ({ label: arms[k], value: models[k].within_5_dollars_pct, text: `${whole.format(models[k].within_5_dollars_pct)}%`, dark: k !== "filtered" }))));
  table($("#fares-table"), "What each model learned, and how close it came", ["Learned from", "To start", "Per mile", "Per minute", "Average miss", "Median miss", "Within $5", "Explained by distance"],
    keys.map((k) => { const m = models[k], c = m.coefficients; return [arms[k], ...[c.base, c.per_mile, c.per_minute, m.mae, m.median_error].map((v) => `$${two(v)}`), `${one(m.within_5_dollars_pct)}%`, percent(r2[k])]; }));
  $("#fares-note").textContent = `Scored on the same ${whole.format(holdout_trips)} trips from November and December.`;
});

