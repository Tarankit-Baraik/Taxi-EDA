import { axis, chart, colors, fade, HOURS, hourLines, indexOf, key, legend, type Option, valueAxis, values } from "./chart";
import { City, mapButtons } from "./city";
import { type Economy, type Eda, type Flows, load, type Rhythms, type Year, type Zone } from "./data";
import {
  $, bars, checked, hourLabel, longDate, MONTHS, one, onTheme, options, ramp, segments, signed, start, table, tip, token, two, whenNear, whole,
} from "./ui";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const thousands = (v: number) => (v ? `${v / 1000}K` : "0");

void start("#week", async () => {
  const { hour_by_weekday: grid, boroughs } = await load<Eda>("eda.json");
  const cells = grid.flatMap((row, d) => row.map((v, h) => [h, d, v]));
  const peak = cells.reduce((a, b) => (b[2] > a[2] ? b : a)), low = cells.reduce((a, b) => (b[2] < a[2] ? b : a));
  $("#week-text").textContent =
    `On an average ${DAY_NAMES[peak[1]]}, ${whole.format(peak[2])} cabs find a rider between ${hourLabel(peak[0])} and ${hourLabel(peak[0] + 1)}. On ${DAY_NAMES[low[1]]} at ${hourLabel(low[0])}, only ${whole.format(low[2])} do. ` +
    `Manhattan alone holds ${whole.format(boroughs.Manhattan)}% of the year.`;
  chart("#week-chart", () => ({
    grid: { left: 40, right: 4, top: 4, bottom: 66 },
    tooltip: { formatter: (p) => { const [h, d, v] = values(p); return tip(`${DAY_NAMES[d]}, ${hourLabel(h)}`, [{ value: whole.format(v), label: "pickups on average" }]); } },
    xAxis: axis({ type: "category", data: HOURS, axisLine: { show: false } }),
    yAxis: axis({ type: "category", inverse: true, data: DAYS, axisLine: { show: false } }),
    visualMap: key(0, peak[2], [whole.format(peak[2]), "0"], ramp()),
    series: [{ type: "heatmap", data: cells, itemStyle: { borderColor: colors().surface, borderWidth: 2, borderRadius: 4 }, emphasis: { itemStyle: { borderColor: colors().ink } } }],
  }));
  table($("#week-table"), "Average citywide pickups", ["Hour", ...DAYS], HOURS.map((label, h) => [label, ...grid.map((row) => whole.format(row[h]))]));
});

whenNear("#calendar", async () => {
  const [year, { timetable_pct: fixed }] = await Promise.all([load<Year>("year.json"), load<Rhythms>("rhythms.json")]), most = Math.max(...year.hour_by_month.flat());
  chart("#ridges", () => ({
    grid: { left: 40, right: 8, top: 56, bottom: 28 },
    tooltip: { formatter: (p) => {
      const m = indexOf(p), row = year.hour_by_month[m], top = Math.max(...row);
      return tip(MONTHS[m], [{ value: whole.format(top), label: `pickups at the peak, ${hourLabel(row.indexOf(top))}` }, { value: whole.format(row.reduce((a, b) => a + b, 0)), label: "pickups a day" }]);
    } },
    xAxis: axis({ type: "value", min: 0, max: 23, interval: 6, splitLine: { show: false }, axisLabel: { color: colors().soft, fontSize: 13, formatter: (v: number) => (v % 6 ? "" : hourLabel(v)) } }),
    yAxis: axis({ type: "category", inverse: true, data: MONTHS, axisLine: { show: false } }),
    series: [{
      type: "custom", data: MONTHS.map((_, i) => i), clip: false,
      renderItem: (_: unknown, api: any) => {
        const m = api.value(0) as number, tall = api.size([0, 1])[1] * 2.1, base = api.coord([0, m])[1] + api.size([0, 1])[1] / 2;
        const line = year.hour_by_month[m].map((v, h) => [api.coord([h, m])[0], base - (v / most) * tall]);
        return { type: "polygon", shape: { points: [[line[0][0], base], ...line, [line[23][0], base]] }, style: { fill: fade(), stroke: colors().surface, lineWidth: 2 }, emphasis: { style: { stroke: colors().ink } } };
      },
    }],
  }) as Option);

  const first = Date.UTC(2025, 0, 1), byDay: { date: string; n: number }[][] = DAYS.map(() => []);
  year.pickups.forEach((n, i) => {
    const d = new Date(first + i * 86_400_000);
    byDay[(d.getUTCDay() + 6) % 7].push({ date: d.toISOString().slice(0, 10), n });
  });
  const stats = byDay.map((days) => {
    const sorted = days.map((d) => d.n).sort((a, b) => a - b), q = (p: number) => sorted[Math.round(p * (sorted.length - 1))];
    const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length, spread = Math.sqrt(sorted.reduce((a, b) => a + (b - mean) ** 2, 0) / sorted.length);
    const width = 0.9 * Math.min(spread, (q(0.75) - q(0.25)) / 1.34) * sorted.length ** -0.2; // Silverman's rule for the smoothing
    const cloud = Array.from({ length: 61 }, (_, i) => 60_000 + i * 2_100).map((x) => [x, sorted.reduce((a, n) => a + Math.exp(-(((x - n) / width) ** 2) / 2), 0) / width]);
    return { low: q(0.25), median: q(0.5), high: q(0.75), cloud };
  });
  const dense = Math.max(...stats.flatMap((s) => s.cloud.map((c) => c[1])));
  chart("#clouds", () => {
    const c = colors();
    return {
      grid: { left: 40, right: 12, top: 16, bottom: 28 },
      tooltip: { formatter: (p) => {
        const { seriesName, dataIndex } = p as unknown as { seriesName: string; dataIndex: number };
        if (seriesName === "cloud") return tip(DAY_NAMES[dataIndex], [{ value: whole.format(stats[dataIndex].median), label: "pickups on the median day" }]);
        const date = (p as unknown as { data: { date: string } }).data.date, holiday = year.holidays[date];
        return tip(longDate(date), [{ value: whole.format(values(p)[0]), label: "pickups" }, ...(holiday ? [{ value: holiday, label: "" }] : [])]);
      } },
      xAxis: axis({ type: "value", min: 60_000, max: 180_000, interval: 30_000, axisLine: { onZero: false, lineStyle: { color: c.axis } }, axisLabel: { color: c.soft, fontSize: 13, formatter: thousands } }),
      yAxis: axis({ type: "value", min: -0.7, max: 6.5, interval: 1, inverse: true, axisLine: { show: false }, splitLine: { show: false }, axisLabel: { color: c.soft, fontSize: 13, formatter: (v: number) => DAYS[v] ?? "" } }),
      series: [
        { name: "cloud", type: "custom", data: stats.map((_, i) => i), renderItem: (_: unknown, api: any) => {
          const d = api.value(0) as number, s = stats[d], unit = api.size([0, 1])[1], at = (x: number, up: number) => { const [px, py] = api.coord([x, d]); return [px, py - up * unit]; };
          const cloud = s.cloud.filter(([, v]) => v > dense / 300).map(([x, v]) => at(x, 0.08 + (0.62 * v) / dense));
          const [x1, y1] = at(s.low, 0.02), [x2] = at(s.high, 0.02), [xm] = at(s.median, 0);
          return { type: "group", children: [
            { type: "polygon", shape: { points: [[cloud[0][0], at(s.low, 0.08)[1]], ...cloud, [cloud.at(-1)![0], at(s.low, 0.08)[1]]] }, style: { fill: fade() } },
            { type: "rect", shape: { x: x1, y: y1, width: x2 - x1, height: 5, r: 2 }, style: { fill: c.ink } },
            { type: "rect", shape: { x: xm - 1.5, y: y1 - 4, width: 3, height: 13 }, style: { fill: c.ink, stroke: c.surface, lineWidth: 1 } },
          ] };
        } },
        { name: "days", type: "scatter", symbolSize: 6, itemStyle: { color: c.model, opacity: 0.6 },
          // The dots spread a little so days with equal totals stay visible.
          data: byDay.flatMap((days, d) => days.map((x, i) => ({ value: [x.n, d + 0.17 + ((i * 7) % 10) * 0.018], date: x.date }))) },
      ],
    } as Option;
  });
  const lowest = year.hour_by_month.map((r) => r.reduce((a, b) => a + b, 0)), calmest = lowest.indexOf(Math.min(...lowest)), fullest = lowest.indexOf(Math.max(...lowest));
  $("#calendar-text").textContent =
    `${new Date(2025, fullest).toLocaleDateString("en-US", { month: "long" })} is the busiest month and ${new Date(2025, calmest).toLocaleDateString("en-US", { month: "long" })} the quietest, ${whole.format(100 * (1 - lowest[calmest] / lowest[fullest]))}% lower. The lonely dots far to the left are holidays. ` +
    `Give every zone one average for each weekday and hour, and that simple timetable already explains ${whole.format(fixed.zone_and_hour)}% of all the ups and downs of the year. The place alone explains ${whole.format(fixed.zone)}%.`;
});

whenNear("#holidays", async () => {
  const { holidays, holiday_change: change } = await load<Year>("year.json"), days = Object.entries(change).sort((a, b) => a[1] - b[1]), [first, last] = [days[0], days.at(-1)!];
  $("#holidays-text").textContent =
    `Not one federal holiday was busier than the weeks around it. ${holidays[first[0]]} empties the streets most, with ${whole.format(-first[1])}% fewer pickups than a usual ${longDate(first[0]).split(",")[0]}. ${holidays[last[0]]} passes almost unnoticed.`;
  $("#holidays-bars").append(bars("Pickups lost against a usual day of the same weekday", days.map(([date, v]) => ({ label: `${holidays[date]}, ${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8))}`, value: -v, text: `${signed(v, whole.format)}%` }))));
});

whenNear("#rhythm", async () => {
  const [data, zones] = await Promise.all([load<Rhythms>("rhythms.json"), load<Zone[]>("zones.json")]);
  $("#rhythm-note").textContent = `Dots that sit close together keep the same hours. This flat picture keeps ${whole.format(data.explained_pct[0] + data.explained_pct[1])}% of the differences between zones.`;
  const HINT = ["Fills up after dinner and peaks past midnight at weekends.", "Residents leave for work early, then cabs are rare.", "Offices, shops and stations keep it busy from morning to evening.", "Quiet mornings, then a long rise through dinner, shows and landings."];
  $("#rhythm-text").textContent = `Sort ${data.zones.length} zones by nothing but their busy hours, and four kinds of place appear. No map was needed, yet every New Yorker would recognise them.`;
  const chosen = () => Number(checked("group"));
  segments("#group", "group", data.groups.map((g) => g.name), () => update(), 2);

  const scatter = chart("#rhythm-map", () => {
    const c = colors(), g = chosen(), part = (inside: boolean) => data.zones.filter((z) => (z.group === g) === inside).map((z) => ({ value: [z.x, z.y, z.id], name: zones[z.id - 1].name }));
    const hidden = axis({ type: "value", scale: true, axisLabel: { show: false }, axisLine: { show: false }, splitLine: { show: false } });
    return {
      grid: { left: 8, right: 8, top: 8, bottom: 8 },
      tooltip: { formatter: (p) => {
        const z = data.zones.find((x) => x.id === values(p)[2])!;
        return tip(zones[z.id - 1].name, [{ value: data.groups[z.group].name, label: "" }, { value: hourLabel(z.peak), label: "is its busiest hour" }]);
      } },
      xAxis: hidden, yAxis: hidden,
      series: [
        { type: "scatter", symbolSize: 11, itemStyle: { color: token("axis"), opacity: 0.7, borderColor: c.surface, borderWidth: 1 }, data: part(false) },
        { type: "scatter", symbolSize: 15, itemStyle: { color: token("seq-4"), borderColor: c.ink, borderWidth: 1.5 }, data: part(true),
          label: { show: true, position: "right", formatter: "{b}", color: c.ink, fontSize: 12 }, labelLayout: { hideOverlap: true } },
      ],
    } as Option;
  }, (instance) => instance.on("click", (p) => {
    const zone = data.zones.find((z) => z.id === values(p)[2]);
    if (!zone) return;
    $<HTMLInputElement>(`input[name=group][value="${zone.group}"]`).checked = true;
    update();
  }));
  const profile = chart("#profile", () => {
    const c = colors(), g = data.groups[chosen()], line = (name: string, data: number[], color: string, area = false) => ({
      name, type: "line", showSymbol: false, smooth: 0.3, data, lineStyle: { width: 2.5, color }, itemStyle: { color }, emphasis: { disabled: true }, ...(area ? { areaStyle: { color: fade(), opacity: 0.75 } } : {}),
    });
    return {
      grid: { left: 40, right: 8, top: 62, bottom: 26 }, legend: legend(["Weekday", "Weekend"]),
      tooltip: { trigger: "axis", formatter: (p) => { const h = indexOf(p); return tip(hourLabel(h), [{ color: c.model, value: `${one(g.weekday[h])}%`, label: "of a weekday's pickups" }, { color: c.ink, value: `${one(g.weekend[h])}%`, label: "of a weekend day's pickups" }]); } },
      xAxis: axis({ type: "category", boundaryGap: false, data: HOURS }),
      yAxis: valueAxis("Share of the day's pickups", { max: 12, interval: 3, axisLabel: { color: c.soft, fontSize: 13, formatter: "{value}%" } }),
      series: [line("Weekday", g.weekday, c.model, true), line("Weekend", g.weekend, c.ink)],
    } as Option;
  });
  const update = () => {
    const g = data.groups[chosen()];
    $("#profile-title").textContent = g.name;
    $("#profile-text").textContent = `${HINT[chosen()]} ${g.zones} zones, ${one(g.pickup_share)}% of pickups.`;
    scatter.draw(false); profile.draw(false);
  };
  update();
});

whenNear("#share", async () => {
  const eda = await load<Eda>("eda.json"), share = eda.concentration.cumulative_share, n = share.length;
  $("#share-text").textContent =
    `Ten zones start ${one(eda.concentration.top_10_share)}% of all trips, and fifty start ${one(eda.concentration.top_50_share)}%. Elsewhere a yellow cab is a rare sight: in the average zone, ${whole.format(eda.concentration.zero_zone_hours_pct)}% of hours pass without a single pickup. ` +
    `The order hardly moves: from one month to the next, the ranking of zones stays almost the same (correlation ${eda.concentration.rank_stability.toFixed(3)}, where 1 is identical). On the Gini scale, from 0 for equal shares to 1 for one zone taking all, the city stands at ${two(eda.concentration.gini)}.`;
  chart("#lorenz", () => {
    const c = colors();
    return {
      grid: { left: 44, right: 16, top: 34, bottom: 50 },
      tooltip: { trigger: "axis", formatter: (p) => { const i = indexOf(p); return tip(`Busiest ${i} of ${n} zones`, [{ value: `${one([0, ...share][i])}%`, label: "of pickups" }]); } },
      xAxis: axis({ type: "value", min: 0, max: n, name: "Zones, busiest first", nameLocation: "middle", nameGap: 30, interval: 50, splitLine: { show: false }, axisLabel: { color: c.soft, fontSize: 13, showMaxLabel: false } }),
      yAxis: valueAxis("Share of all pickups", { max: 100, axisLabel: { color: c.soft, fontSize: 13, formatter: "{value}%" } }),
      series: [{
        type: "line", showSymbol: false, data: [0, ...share].map((v, i) => [i, v]), lineStyle: { width: 3, color: c.model }, itemStyle: { color: c.model }, areaStyle: { color: fade(), opacity: 0.8 },
        markLine: { silent: true, symbol: "none", lineStyle: { color: c.ink, type: "solid", width: 1 }, label: { color: c.ink, fontSize: 13, position: "insideStartTop", rotate: 0, align: "left" },
          data: [10, 50].map((x, i) => ({ xAxis: x, label: { offset: [6, -6 - 22 * i], formatter: `${x} zones, ${whole.format(share[x - 1])}%` } })) },
      }],
    } as Option;
  });
  $("#boroughs").append(bars("The year by borough", Object.entries(eda.boroughs).map(([name, v]) => ({ label: name === "EWR" ? "Newark Airport" : name, value: v, text: v ? `${two(v)}%` : "<0.01%" }))));
  $("#top-zones").append(bars("The ten busiest zones, in millions of pickups", eda.top_zones.map((z) => ({ label: z.name, value: z.pickups, text: two(z.pickups / 1e6) }))));
});

whenNear("#routes", async () => {
  const [flows, zones, shapes] = await Promise.all([load<Flows>("flows.json"), load<Zone[]>("zones.json"), load<object>("zones.geojson")]);
  const periods = Object.keys(flows.periods), origin = $<HTMLSelectElement>("#origin"), name = (id: number) => zones[id - 1].name;
  $("#routes-text").textContent = `The strongest routes are short hops between neighbours, most of them on the Upper East Side. Hardly anyone rides in a circle: ${one(flows.same_zone_pct)}% of trips end in the zone where they began.`;
  segments("#period", "period", periods, () => update());
  options(origin, [["", "All zones, strongest routes"], ...Object.keys(flows.from_zone).map((id): [string, string] => [id, name(Number(id))]).sort((a, b) => a[1].localeCompare(b[1]))]);
  let routes: [number, number, number][] = [];
  const city = new City($("#routes-map"), zones, shapes, {
    tooltip: (z) => {
      const out = routes.filter((r) => r[0] === z.id), into = routes.filter((r) => r[1] === z.id), sum = (r: typeof routes) => r.reduce((a, x) => a + x[2], 0);
      return tip(z.name, out.length + into.length ? [{ value: whole.format(sum(out)), label: "trips a day leave on the routes shown" }, { value: whole.format(sum(into)), label: "arrive" }] : [{ value: z.borough, label: "" }]);
    },
    onSelect: (z) => {
      if (!flows.from_zone[z.id]) return;
      origin.value = String(z.id);
      update();
    },
  });
  const paint = () => {
    const load = zones.map((z) => routes.reduce((a, r) => a + (r[0] === z.id || r[1] === z.id ? r[2] : 0), 0)), most = Math.max(...load), color = ramp();
    city.show(load.map((v) => ({ color: color[v ? 1 + Math.ceil((3 * v) / most) : 0], height: 0 })));
  };
  mapButtons("#routes-tools", $("#routes-map"), city);
  onTheme($("#routes-map"), paint);
  const update = () => {
    const from = Number(origin.value), period = periods[Number(checked("period"))];
    // Per-zone routes exist for the whole day only.
    for (const input of document.querySelectorAll<HTMLInputElement>("input[name=period]")) input.disabled = Boolean(from) && input.value !== "0";
    if (from) $<HTMLInputElement>("input[name=period]").checked = true;
    routes = from ? flows.from_zone[from].map(([to, n]) => [from, to, n]) : flows.periods[period];
    city.arcs = routes.filter(([a, b]) => a !== b).map(([a, b, weight]) => ({ from: a - 1, to: b - 1, weight }));
    city.selected = from - 1;
    city.pinText = from ? name(from) : "";
    paint();
    $("#routes-title").textContent = from ? `Where cabs from ${name(from)} go` : `Strongest routes, ${period.toLowerCase()}`;
    table($("#routes-table"), "Trips on an average day", [from ? "To" : "Route", "Trips"], routes.slice(0, 10).map(([a, b, n]) => [from ? name(b) : `${name(a)} to ${name(b)}`, n < 10 ? one(n) : whole.format(n)]));
  };
  origin.addEventListener("change", update);
  update();
});

whenNear("#balance", async () => {
  const [{ balance }, zones] = await Promise.all([load<Flows>("flows.json"), load<Zone[]>("zones.json")]), periods = Object.keys(balance);
  const update = () => {
    const period = periods[Number(checked("when"))], net = balance[period].map((n, i) => ({ label: zones[i].name, value: Math.abs(n), n, text: whole.format(Math.abs(n)) }));
    const short = net.filter((z) => z.n < 0).sort((a, b) => a.n - b.n).slice(0, 8), over = net.filter((z) => z.n > 0).sort((a, b) => b.n - a.n).slice(0, 8);
    // Both lists share one scale, so their bars can be compared.
    const most = Math.max(short[0].value, over[0].value), scaled = (title: string, rows: typeof short, dark: boolean) => {
      const list = bars(title, rows.map((r) => ({ ...r, dark })));
      list.querySelectorAll("p").forEach((p, i) => p.style.setProperty("--share", String(rows[i].value / most)));
      return list;
    };
    $("#balance-bars").replaceChildren(scaled("Cabs run short: more riders leave than arrive", short, false), scaled("Cabs pile up: more riders arrive than leave", over, true));
  };
  const empty = balance[periods[0]].reduce((a, n) => a + Math.max(n, 0), 0);
  $("#balance-text").textContent =
    `Riders do not travel in equal numbers both ways. To start the next day where they began, the city’s cabs must make at least ${whole.format(Math.round(empty / 100) * 100)} drives a day with nobody in the back. In the morning they pile up around the offices of Midtown, and at night around the homes of the Upper East Side.`;
  segments("#when", "when", periods, update);
  update();
});

whenNear("#speed", async () => {
  const e = await load<Economy>("economy.json"), at = (row: number[], pick: (...v: number[]) => number) => row.indexOf(pick(...row));
  const { weekday, weekend } = e.mph, fast = at(weekday, Math.max), slow = at(weekday, Math.min), rest = at(weekend, Math.min), jfk = e.jfk_to_midtown_minutes, quick = at(jfk, Math.min), long = at(jfk, Math.max);
  $("#speed-text").textContent =
    `On a weekday a cab averages ${one(weekday[fast])} mph at ${hourLabel(fast)} and ${one(weekday[slow])} mph at ${hourLabel(slow)}. Weekends wake up later and never get quite as stuck: their slowest hour is ${hourLabel(rest)}, at ${one(weekend[rest])} mph.`;
  chart("#speed-chart", () => hourLines("Miles per hour", [{ name: "Weekday", data: weekday, color: colors().model }, { name: "Weekend", data: weekend, color: colors().ink }], (v) => `${one(v)} mph`, "on average", { min: 0 }, fade()));
  $("#jfk-note").textContent = `The median ride takes ${whole.format(jfk[quick])} minutes at ${hourLabel(quick)} and ${whole.format(jfk[long])} at ${hourLabel(long)}.`;
  chart("#jfk-chart", () => hourLines("Minutes", [{ name: "Weekday", data: jfk, color: colors().model }], (v) => `${whole.format(v)} minutes`, "for the median ride", { min: 0 }, fade()));
  const pay = e.fare_per_hour, best = at(pay, Math.max), worst = at(pay, Math.min);
  chart("#pay-chart", () => hourLines("Dollars per hour", [{ name: "Fare", data: pay, color: colors().model }], (v) => `$${two(v)}`, "an hour, fares only", { min: 0 }, fade()));
  $("#speed-more").textContent =
    `Traffic sets the driver’s pay as well. With a rider on board, the meter collects $${whole.format(pay[best])} an hour at ${hourLabel(best)} and $${whole.format(pay[worst])} at ${hourLabel(worst)}.`;
});

whenNear("#trips", async () => {
  const eda = await load<Eda>("eda.json"), UNIT = { miles: "miles", minutes: "minutes", mph: "mph" };
  const now = () => { const k = checked("measure") as keyof typeof UNIT; return { d: eda.distributions[k], unit: UNIT[k] }; };
  const { draw } = chart("#trips-chart", () => {
    const { d, unit } = now(), c = colors(), bin = (i: number) => (i === 39 ? `${d.edges[i]}+` : `${d.edges[i]}–${d.edges[i + 1]}`);
    const middle = (i: number) => d.edges[i + 1] > d.percentiles.p25 && d.edges[i] < d.percentiles.p75;
    return {
      grid: { left: 40, right: 8, top: 34, bottom: 48 },
      tooltip: { formatter: (p) => { const i = indexOf(p); return tip(`${bin(i)} ${unit}`, [{ value: `${two(d.share[i])}%`, label: "of valid trips" }]); } },
      xAxis: axis({ type: "category", data: d.share.map((_, i) => String(d.edges[i])), name: unit, nameLocation: "middle", nameGap: 30 }),
      yAxis: valueAxis("Share of trips", { axisLabel: { color: c.soft, fontSize: 13, formatter: "{value}%" } }),
      series: [{ type: "bar", barCategoryGap: 2, data: d.share.map((value, i) => ({ value, itemStyle: { color: middle(i) ? token("seq-4") : token("axis"), borderRadius: [4, 4, 0, 0] } })) }],
    } as Option;
  });
  const update = () => {
    const { d, unit } = now(), p = d.percentiles;
    $("#trips-text").textContent = `Half of all rides fall between ${p.p25} and ${p.p75} ${unit}, the yellow part. The median is ${p.p50}, and one in a hundred runs past ${p.p99}.`;
    table($("#trips-table"), "Percentiles of valid trips", ["Percentile", unit], Object.entries(p).map(([k, v]) => [k.slice(1), v]));
    draw(false);
  };
  $("#trips form").addEventListener("change", update);
  update();
});

whenNear("#tests", async () => {
  const { tests } = await load<Eda>("eda.json");
  table($("#tests-table"), "Daily citywide pickups, with p-values adjusted for running four tests", ["Question", "Compared", "Days", "Median", "Test", "Effect", "Adjusted p"],
    tests.map((t) => [t.question, t.groups.join(" vs "), t.n.join(" vs "), t.medians.map((v) => whole.format(v)).join(" vs "), t.test, signed(t.effect, two), t.p_holm]));
});
