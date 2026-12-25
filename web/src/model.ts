import { axis, chart, colors, HOURS, indexOf, legend, type Option, valueAxis, values } from "./chart";
import { type Attribution, type Behaviour, type Benchmark, load, type Zone } from "./data";
import {
  $, bars, checked, hourLabel, one, options, poles, segments, signed, start, table, tip, two, whenNear, whole, zoneOptions,
} from "./ui";

const sum = (row: number[]) => row.reduce((a, b) => a + b, 0);
const times = (factor: number) => `×${two(factor)}`;

void start("#whatif", async () => {
  const [{ whatif }, zones] = await Promise.all([load<Behaviour>("behaviour.json"), load<Zone[]>("zones.json")]);
  const zone = $<HTMLSelectElement>("#zone"), holiday = $<HTMLInputElement>("#holiday"), sliders = [$<HTMLInputElement>("#recent"), $<HTMLInputElement>("#habit")];
  const same = whatif.factors.indexOf(1);
  options(zone, whatif.zones.map((id, i) => [String(i), zones[id - 1].name]), String(whatif.zones.indexOf(230)));
  segments("#day", "day", whatif.days, () => update());
  const now = () => {
    const grid = whatif.pickups[Number(zone.value)][Number(checked("day"))], [recent, habit] = sliders.map((s) => Number(s.value));
    return { grid, before: grid[0][same][same], after: grid[Number(holiday.checked)][recent][habit] };
  };
  const view = chart("#whatif-chart", () => {
    const { grid, before, after } = now(), c = colors(), names = ["Real inputs", "Your inputs"];
    return {
      grid: { left: 44, right: 12, top: 62, bottom: 26 }, legend: legend(names),
      tooltip: { trigger: "axis", formatter: (p) => { const h = indexOf(p); return tip(HOURS[h], [{ color: c.model, value: whole.format(after[h]), label: "with your inputs" }, { color: c.base, value: whole.format(before[h]), label: "with real inputs" }]); } },
      xAxis: axis({ type: "category", data: HOURS, boundaryGap: false }),
      // One scale per zone and day, so a move of the slider moves the line and not the axis.
      yAxis: valueAxis("Forecast pickups per hour", { min: 0, max: Math.ceil(Math.max(...grid.flat(3)) / 100) * 100 }),
      series: [
        { name: names[0], type: "line", data: before, showSymbol: false, lineStyle: { color: c.base, width: 2, type: "dashed" }, itemStyle: { color: c.base } },
        { name: names[1], type: "line", data: after, showSymbol: false, lineStyle: { color: c.model, width: 3 }, itemStyle: { color: c.model }, areaStyle: { color: c.model, opacity: 0.14 } },
      ],
    } as Option;
  });
  const update = () => {
    for (const slider of sliders) {
      const change = 100 * (whatif.factors[Number(slider.value)] - 1), text = change ? `${signed(change, whole.format)}%` : "as it was";
      $(`output[for="${slider.id}"]`).textContent = slider.ariaValueText = text;
    }
    const { before, after } = now(), gap = after.map((v, h) => v - before[h]), top = gap.reduce((a, v, h) => (Math.abs(v) > Math.abs(gap[a]) ? h : a), 0);
    $("#whatif-text").textContent = gap[top]
      ? `The day goes from ${whole.format(sum(before))} to ${whole.format(sum(after))} forecast pickups (${signed(100 * (sum(after) / sum(before) - 1))}%). The largest change is at ${hourLabel(top)}, ${signed(gap[top], whole.format)}.`
      : "This is the day as it happened.";
    view.draw(false);
    table($("#whatif-table"), "Forecast pickups per hour", ["Hour", "Real inputs", "Your inputs"], HOURS.map((h, i) => [h, whole.format(before[i]), whole.format(after[i])]));
  };
  for (const control of [zone, holiday, ...sliders]) control.addEventListener("input", update);
  update();
});

whenNear("#inputs", async () => {
  const [data, { beeswarm }, zones] = await Promise.all([load<Attribution>("attribution.json"), load<Behaviour>("behaviour.json"), load<Zone[]>("zones.json")]);
  const scope = $<HTMLSelectElement>("#scope"), labels = new Map(data.global.map((g) => [g.feature, g.label]));
  options(scope, [["", "All zones"], ...zoneOptions(zones.filter((z) => data.by_zone[z.id]))]);
  const update = () => {
    const local = data.by_zone[scope.value];
    const rows = local ? data.by_zone_features.map((f, i) => ({ label: labels.get(f)!, value: local[i] })).sort((a, b) => b.value - a.value) : data.global.slice(0, 10).map((g) => ({ label: g.label, value: g.importance }));
    $("#inputs-bars").replaceChildren(bars(`Average push on the forecast, ${local ? zones[Number(scope.value) - 1].name : "all zones"}`, rows.map((r) => ({ ...r, text: times(Math.exp(r.value)) }))));
  };
  scope.addEventListener("change", update);
  update();
  table($("#inputs-table"), "Average effect of each input. Direction runs from −1, where a high value lowers the forecast, to 1, where it raises it", ["Input", "Multiplies or divides by", "Direction"],
    data.global.map((g) => [g.label, two(Math.exp(g.importance)), g.direction === null ? null : signed(g.direction, two)]));

  const dots = beeswarm.flatMap(({ effect, value_rank }, row) => {
    // Points that would overlap are stacked up and down from the centre of the row.
    const seen = new Map<number, number>();
    return effect.map((e, i) => {
      const bin = Math.round(e / 0.05), k = seen.get(bin) ?? 0;
      seen.set(bin, k + 1);
      return { row, x: Math.exp(e), rank: value_rank[i], dy: Math.min(17, Math.ceil(k / 2) * 2.2) * (k % 2 ? 1 : -1) };
    });
  });
  chart("#swarm", () => {
    const c = colors(), scale = poles().with(3, c.base), narrow = $("#swarm").clientWidth < 460;
    return {
      grid: { left: narrow ? 104 : 158, right: 14, top: 6, bottom: 48 },
      tooltip: { formatter: (p) => { const d = dots[indexOf(p)]; return tip(beeswarm[d.row].label, [{ value: times(d.x), label: "effect on this forecast" }, ...(d.rank === null ? [] : [{ value: `${whole.format(100 * d.rank)}%`, label: "of sampled hours had a lower value" }])]); } },
      xAxis: axis({ type: "log", logBase: 2, name: "Multiplies the forecast by", nameLocation: "middle", nameGap: 30, axisLabel: { color: c.soft, fontSize: 13, formatter: (v: number) => `×${v}`, hideOverlap: true } }),
      yAxis: axis({ type: "category", inverse: true, data: beeswarm.map((b) => b.label), axisLine: { show: false }, axisLabel: { color: c.ink, fontSize: 13, width: narrow ? 96 : 150, overflow: "break" } }),
      series: [{
        type: "scatter", symbolSize: 5, animation: false,
        data: dots.map((d) => ({ value: [d.x, d.row], symbolOffset: [0, d.dy], itemStyle: { color: d.rank === null ? c.base : scale[Math.min(6, Math.floor(d.rank * 7))] } })),
        markLine: { silent: true, symbol: "none", label: { show: false }, lineStyle: { color: c.soft, type: "solid", width: 1 }, z: 1, data: [{ xAxis: 1 }] },
      }],
    } as Option;
  });
});

whenNear("#shape", async () => {
  const { pdp } = await load<Behaviour>("behaviour.json");
  const now = () => {
    const f = pdp[Number(checked("feature"))], ratio = f.feature.startsWith("city");
    return { f, format: (v: number) => (ratio ? times(v) : whole.format(v)), mean: f.x.map((_, i) => sum(f.lines.map((l) => l[i])) / f.lines.length) };
  };
  segments("#feature", "feature", pdp.map((f) => f.label), () => update());
  const view = chart("#shape-chart", () => {
    const { f, format, mean } = now(), c = colors(), line = (row: number[], extra: object) => ({ type: "line", data: row.map((v, i) => [f.x[i], v]), showSymbol: false, emphasis: { disabled: true }, ...extra });
    return {
      grid: { left: 44, right: 20, top: 34, bottom: 48 },
      tooltip: { trigger: "axis", formatter: (p) => {
        const i = indexOf(p), at = f.lines.map((l) => l[i]);
        return tip(`${f.label}: ${format(f.x[i])}`, [{ color: c.model, value: whole.format(mean[i]), label: "forecast on average" }, { color: c.base, value: `${whole.format(Math.min(...at))} to ${whole.format(Math.max(...at))}`, label: "across the 24 hours" }]);
      } },
      xAxis: axis({ type: "value", min: f.x[0], max: f.x.at(-1), name: f.label, nameLocation: "middle", nameGap: 30, splitLine: { show: false }, axisLabel: { color: c.soft, fontSize: 13, showMinLabel: false, showMaxLabel: false, formatter: format } }),
      yAxis: valueAxis("Forecast pickups", { min: 0 }),
      series: [...f.lines.map((l) => line(l, { lineStyle: { color: c.base, width: 1, opacity: 0.55 } })), line(mean, { z: 5, lineStyle: { color: c.model, width: 4 }, itemStyle: { color: c.model } })],
    } as Option;
  });
  const update = () => {
    const { f, format, mean } = now(), middle = 10;
    $("#shape-text").textContent =
      `From ${format(f.x[0])} to ${format(f.x[middle])} the average forecast moves by ${signed(mean[middle] - mean[0], whole.format)}, and from there to ${format(f.x.at(-1)!)} by ${signed(mean.at(-1)! - mean[middle], whole.format)}.`;
    view.draw();
  };
  update();
});

whenNear("#single", async () => {
  const { local } = await load<Attribution>("attribution.json"), pick = $<HTMLSelectElement>("#case");
  options(pick, local.map((l, i) => [String(i), l.label]));
  const now = () => {
    const l = local[Number(pick.value)], known = l.contributions.reduce((a, c) => a * c.factor, l.base);
    let at = l.base;
    const steps = [...l.contributions, { label: "Everything else", value: null, factor: l.predicted / known }].map((c) => {
      const from = at;
      at *= c.factor;
      return { label: c.value === null ? c.label : `${c.label} (${whole.format(c.value) === "0" || Math.abs(c.value) < 5 ? c.value : whole.format(c.value)})`, from, to: at, text: times(c.factor), total: false };
    });
    const total = (label: string, to: number, text: string) => ({ label, from: 0, to, text, total: true });
    return { l, rows: [total("Typical hour", l.base, whole.format(l.base)), ...steps, total("Forecast", l.predicted, whole.format(l.predicted)), total("Actual", l.actual, whole.format(l.actual))] };
  };
  const view = chart("#single-chart", () => {
    const c = colors(), { rows } = now(), narrow = $("#single-chart").clientWidth < 560, floor = 10;
    return {
      grid: { left: narrow ? 150 : 250, right: 44, top: 4, bottom: 30 },
      tooltip: { formatter: (p) => { const r = rows[indexOf(p)]; return tip(r.label, r.total ? [{ value: r.text, label: "pickups" }] : [{ value: r.text, label: `from ${whole.format(r.from)} to ${whole.format(r.to)}` }]); } },
      xAxis: axis({ type: "log", min: floor, max: 1000, axisLine: { show: false }, axisLabel: { color: c.soft, fontSize: 13, formatter: (v: number) => whole.format(v) } }),
      yAxis: axis({ type: "category", inverse: true, data: rows.map((r) => r.label), axisLine: { show: false }, axisLabel: { color: c.ink, fontSize: narrow ? 12 : 14, width: narrow ? 142 : 240, overflow: "break" } }),
      series: [{
        type: "custom", encode: { x: [1, 2], y: 0 }, data: rows.map((r, i) => [i, Math.max(r.from, floor), r.to]),
        renderItem: (_: unknown, api: any) => {
          const i = api.value(0), r = rows[i], [x1, y] = api.coord([api.value(1), i]), [x2] = api.coord([api.value(2), i]), row = api.size([0, 1])[1], half = Math.min(11, row * 0.34);
          const up = r.to >= r.from, right = Math.max(x1, x2);
          return { type: "group", children: [
            { type: "rect", shape: { x: Math.min(x1, x2), y: y - half, width: Math.max(2, Math.abs(x2 - x1)), height: 2 * half, r: r.total ? [0, 4, 4, 0] : up ? [0, 4, 4, 0] : [4, 0, 0, 4] }, style: { fill: r.total ? c.ink : up ? c.model : poles()[1] } },
            { type: "text", style: { x: right + 7, y, text: r.text, fill: c.ink, verticalAlign: "middle", font: "550 13px 'Archivo Variable', system-ui, sans-serif" } },
            ...(i < rows.length - 2 ? [{ type: "line", shape: { x1: x2, y1: y + half, x2, y2: y + row - half }, style: { stroke: c.axis, lineWidth: 1 } }] : []),
          ] };
        },
      }],
    } as Option;
  });
  const update = () => {
    const { l, rows } = now();
    $("#single-text").textContent = `Forecast ${whole.format(l.predicted)}, actual ${whole.format(l.actual)}: a miss of ${one((100 * Math.abs(l.predicted - l.actual)) / l.actual)}%.`;
    table($("#single-table"), l.label, ["Step", "Effect", "Forecast so far"], rows.map((r) => [r.label, r.total ? null : r.text, whole.format(r.to)]));
    view.draw();
  };
  pick.addEventListener("change", update);
  update();
});

whenNear("#training", async () => {
  const [{ learning: l }, a, { search }] = await Promise.all([load<Behaviour>("behaviour.json"), load<Attribution>("attribution.json"), load<Benchmark>("benchmark.json")]);
  const hundred = l.rounds.indexOf(100), last = l.rounds.length - 1;
  $("#learning-text").textContent = `The first 100 trees cut the error on new weeks from ${one(l.tune[0])} to ${one(l.tune[hundred])} trips. The next ${whole.format(l.rounds[last] - 100)} only reach ${one(l.tune[last])}, so training stops there.`;
  chart("#learning", () => {
    const c = colors(), rows = [["Weeks it learned from", l.train, c.base], ["New weeks", l.tune, c.model]] as const;
    return {
      grid: { left: 40, right: 16, top: 62, bottom: 48 }, legend: legend(rows.map((r) => r[0])),
      tooltip: { trigger: "axis", formatter: (p) => { const i = indexOf(p); return tip(`${whole.format(l.rounds[i])} trees`, rows.map(([name, row, color]) => ({ color, value: one(row[i]), label: `trips, ${name.toLowerCase()}` }))); } },
      xAxis: axis({ type: "log", min: 1, max: 2000, name: "Trees in the model", nameLocation: "middle", nameGap: 30, splitLine: { show: false }, axisLabel: { color: c.soft, fontSize: 13, showMaxLabel: false, formatter: (v: number) => whole.format(v) } }),
      yAxis: valueAxis("Typical miss in trips (RMSE)", { min: 0 }),
      series: rows.map(([name, row, color]) => ({ name, type: "line", data: row.map((v, i) => [l.rounds[i], v]), symbol: "circle", symbolSize: 7, lineStyle: { color, width: 2.5 }, itemStyle: { color, borderColor: c.surface, borderWidth: 1.5 } })),
    } as Option;
  });

  const CLUES: Record<string, string> = {
    "Recent and daily lags": "The last hours", "Weekly lags": "The same hour before", "Rolling mean and std": "The recent trend", "Neighbouring zones": "The neighbours",
    "City-wide level": "The whole city", "Hour, weekday, holiday": "Clock and calendar", Zone: "The place",
  };
  const full = a.group_ablation["All features"];
  // The month is not an input of the final model; its row is a trial that added it.
  const cost = Object.entries(a.group_ablation).filter(([name]) => name !== "All features" && name !== "Month").map(([name, rmse]) => ({ name: CLUES[name], cost: rmse - full })).sort((x, y) => y.cost - x.cost);
  $("#ablation-text").textContent = `Take a group away, train again, and see how much the error grows. Losing the same hour before costs little, because other clues echo it. Adding the month made things worse by ${two(a.group_ablation.Month - full)}.`;
  chart("#ablation", () => {
    const c = colors();
    return {
      grid: { left: 158, right: 52, top: 4, bottom: 8 },
      tooltip: { formatter: (p) => { const r = cost[indexOf(p)]; return tip(r.name, [{ value: signed(r.cost, two), label: "trips of error without it" }]); } },
      xAxis: axis({ type: "value", min: -0.1, max: 0.9, show: false }),
      yAxis: axis({ type: "category", inverse: true, data: cost.map((r) => r.name), axisLine: { show: false }, axisLabel: { color: c.ink, fontSize: 13, width: 150, overflow: "break" } }),
      series: [{ type: "bar", barWidth: 20, data: cost.map((r) => ({ value: r.cost, itemStyle: { color: r.cost < 0 ? c.base : c.model, borderRadius: r.cost < 0 ? [4, 0, 0, 4] : [0, 4, 4, 0] } })), label: { show: true, position: "right", color: c.ink, fontSize: 13, formatter: (p: { dataIndex: number }) => signed(cost[p.dataIndex].cost, two) } }],
    } as Option;
  });

  const DIMS: [key: string, name: string][] = [
    ["max_depth", "Tree depth"], ["eta", "Learning rate"], ["min_child_weight", "Smallest leaf"], ["subsample", "Share of rows"],
    ["colsample_bytree", "Share of inputs"], ["lambda", "Penalty"], ["rounds", "Trees"], ["tuning_rmse", "Error"],
  ];
  const trials = search.map((s) => DIMS.map(([k]) => (k === "rounds" ? s.rounds : k === "tuning_rmse" ? s.tuning_rmse : s.params[k])));
  chart("#search", () => {
    const c = colors(), narrow = $("#search").clientWidth < 640;
    return {
      parallel: { left: narrow ? 116 : 40, right: narrow ? 22 : 50, top: narrow ? 14 : 46, bottom: 26, layout: narrow ? "vertical" : "horizontal", parallelAxisDefault: {
        nameTextStyle: { color: c.ink, fontSize: 13 }, nameLocation: narrow ? "start" : "end", nameGap: narrow ? 14 : 18, axisLine: { lineStyle: { color: c.axis, width: 1.5 } }, axisTick: { show: false }, minorTick: { show: false }, splitLine: { show: false }, axisLabel: { color: c.soft, fontSize: 12 },
      } },
      parallelAxis: DIMS.map(([, name], dim) => ({ dim, name, type: "value", scale: true, splitNumber: narrow ? 2 : 3 })),
      tooltip: { trigger: "item", formatter: (p) => { const row = values(p); return tip(`Error ${two(row[7])} trips`, DIMS.slice(0, 7).map(([, name], i) => ({ value: String(row[i]), label: name.toLowerCase() }))); } },
      series: [
        { type: "parallel", lineStyle: { color: c.base, width: 1.5, opacity: 0.6 }, emphasis: { lineStyle: { width: 3, opacity: 1 } }, data: trials.slice(1) },
        { type: "parallel", z: 5, lineStyle: { color: c.model, width: 4, opacity: 1 }, data: trials.slice(0, 1) },
      ],
    } as Option;
  });
  table($("#search-table"), "Best first", DIMS.map(([, name]) => name), trials.map((row) => row.map((v) => whole.format(v) === String(v) || v < 20 ? String(v) : whole.format(v))));
});
