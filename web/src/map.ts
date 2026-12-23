import { load, type MapDay, type Zone } from "./data";
import { $, chart, color, diverging, echarts, hourLabel, latest, options, sequential, signed, table, tip, whole } from "./ui";
import type { State } from "./main";

type View = "actual" | "predicted" | "error";

const amount = [
  { max: 0, label: "0" }, { min: 0.01, max: 4.99, label: "1–4" }, { min: 5, max: 19.99, label: "5–19" },
  { min: 20, max: 49.99, label: "20–49" }, { min: 50, max: 99.99, label: "50–99" },
  { min: 100, max: 199.99, label: "100–199" }, { min: 200, label: "200+" },
].map((piece, i) => ({ ...piece, color: sequential[i] }));

const error = [
  { max: -30, label: "30+ too few" }, { min: -29.99, max: -10, label: "10–29 too few" },
  { min: -9.99, max: -3, label: "3–9 too few" }, { min: -2.99, max: 2.99, label: "Within 3" },
  { min: 3, max: 9.99, label: "3–9 too many" }, { min: 10, max: 29.99, label: "10–29 too many" },
  { min: 30, label: "30+ too many" },
].map((piece, i) => ({ ...piece, color: diverging[i] }));

export function mapView(state: State, zones: Zone[], geojson: object): () => Promise<void> {
  echarts.registerMap("zones", geojson as never);
  const { instance, draw } = chart("#map");
  const date = $<HTMLInputElement>("#map-date"), hour = $<HTMLInputElement>("#map-hour"), view = $<HTMLSelectElement>("#map-view");

  const update = latest("#map-section", async () => {
    if (!date.validity.valid) return;
    const day = await load<MapDay>(`map/${date.value}.json`);
    return () => render(day);
  });

  function render(day: MapDay): void {
    const h = Number(hour.value), forecast = day[state.horizon];
    // January to March trained the first model, so no honest forecast exists for those dates.
    for (const option of view.options) option.disabled = option.value !== "actual" && !forecast;
    if (!forecast && view.value !== "actual") view.value = "actual";
    const shown = view.value as View;
    $("#map-hour-label").textContent = hourLabel(h);

    const actual = day.actual[h], predicted = forecast?.[h];
    const rows = zones.map((zone, i) => {
      const tenths = predicted?.[i] ?? null, p = tenths === null ? null : tenths / 10;
      return { zone, actual: actual[i], predicted: p, error: p === null ? null : p - actual[i] };
    });
    const total = actual.reduce((a, b) => a + b, 0);
    const known = rows.filter((r) => r.predicted !== null);
    const expected = known.reduce((a, r) => a + r.predicted!, 0);
    const missed = known.reduce((a, r) => a + Math.abs(r.error!), 0);
    const when = `${new Date(`${day.date}T00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}, ${hourLabel(h)}`;
    $("#map-readout").textContent = `${when}: ${whole.format(total)} pickups` + (known.length
      ? `, ${whole.format(expected)} predicted. Zone errors add up to ${whole.format(missed)} trips.`
      : forecast
        ? ". No forecast is scored for this hour because the clocks changed."
        : ". Forecasts start in April, once the model has three months to learn from.");

    draw({
      aria: { enabled: true, label: { description: `Map of New York taxi zones for ${when}. The table below lists the same values.` } },
      tooltip: {
        trigger: "item",
        formatter: (p) => {
          const r = rows[Number((p as { name: string }).name) - 1];
          return tip(`${r.zone.name}, ${r.zone.borough}`, [
            { value: whole.format(r.actual), label: "actual" },
            ...(r.predicted === null ? [] : [
              { value: whole.format(r.predicted), label: "predicted" },
              { value: signed(r.error!, whole.format), label: "error" },
            ]),
          ]);
        },
      },
      visualMap: {
        type: "piecewise", pieces: shown === "error" ? error : amount, left: 0, bottom: 0, itemGap: 6,
        textStyle: { color: color.ink, fontSize: 13 }, outOfRange: { color: "#fff" },
      },
      series: [{
        type: "map", map: "zones", nameProperty: "id", roam: true, scaleLimit: { min: 1, max: 14 },
        // Opens on Manhattan and the inner boroughs, where nearly all trips start.
        center: center ?? [-73.93, 40.735], zoom: zoom ?? (instance.getWidth() < 600 ? 2.2 : 2.6),
        label: { show: false }, selectedMode: "single",
        itemStyle: { borderColor: "#fff", borderWidth: 0.7, areaColor: "#fff" },
        emphasis: { label: { show: false }, itemStyle: { areaColor: undefined, borderColor: color.ink, borderWidth: 2 } },
        // The default highlight fill would hide the selected zone's value.
        select: { label: { show: false }, itemStyle: { color: undefined, areaColor: undefined, borderColor: "#f7c325", borderWidth: 3.5 } },
        data: rows.map((r) => ({
          name: String(r.zone.id), value: r[shown] ?? NaN, selected: r.zone.id === state.zone,
        })),
      }],
    });
    table($("#map-table"), when, ["Zone", "Borough", "Actual", "Predicted", "Error"],
      rows.filter((r) => r.actual > 0 || (r.predicted ?? 0) >= 1).sort((a, b) => b.actual - a.actual)
        .map((r) => [r.zone.name, r.zone.borough, whole.format(r.actual), r.predicted === null ? null : whole.format(r.predicted), r.error === null ? null : signed(r.error, whole.format)]));
  }

  let center: number[] | undefined, zoom: number | undefined;
  instance.on("georoam", () => {
    const [series] = instance.getOption().series as { center: number[]; zoom: number }[];
    ({ center, zoom } = series);
  });
  instance.on("click", (p) => {
    const zone = zones[Number(p.name) - 1];
    if (zone?.modelled) state.setZone(zone.id);
  });
  for (const control of [date, hour, view]) control.addEventListener("input", () => void update());
  return update;
}

export function seriesView(state: State, zones: Zone[]): () => Promise<void> {
  const { instance, draw } = chart("#series");
  const zone = $<HTMLSelectElement>("#series-zone"), range = $<HTMLSelectElement>("#series-range");
  const showNaive = $<HTMLInputElement>("#series-naive"), showBand = $<HTMLInputElement>("#series-band");
  options(zone, zones.filter((z) => z.modelled).sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id)
    .map((z) => [String(z.id), `${z.name} (${z.borough}, about ${z.mean < 1 ? "<1" : whole.format(z.mean)} an hour)`]), String(state.zone));

  let visible: () => void = () => {};
  const update = latest("#series-section", async () => {
    zone.value = String(state.zone);
    const series = await load<import("./data").Series>(`series/${state.zone}.json`);
    return () => {
      const start = Date.parse(`${series.start}Z`), at = (i: number) => start + i * 3_600_000;
      const { point, low, high } = series[state.horizon];
      const stamp = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", timeZone: "UTC" });
      const line = (name: string, data: (number | null)[], stroke: string, extra = {}) => ({
        name, type: "line" as const, showSymbol: false, data: data.map((v, i) => [at(i), v]),
        lineStyle: { width: 2, color: stroke }, itemStyle: { color: stroke }, emphasis: { disabled: true }, ...extra,
      });
      const [from, to] = range.value.split(",").map((d) => Date.parse(`${d}T00:00Z`));
      const invisible = { silent: true, symbol: "none", stack: "band", lineStyle: { opacity: 0 } };
      draw({
        grid: { left: 48, right: 12, top: 44, bottom: 86 },
        legend: { top: 0, left: 0, itemGap: 22, icon: "roundRect", itemWidth: 18, itemHeight: 4, textStyle: { color: color.ink, fontSize: 14 }, selectedMode: false,
          data: ["Actual", "Forecast", ...(showNaive.checked ? ["Last week's value"] : []), ...(showBand.checked ? ["80% range"] : [])] },
        tooltip: {
          trigger: "axis",
          formatter: (p: unknown) => {
            const i = (p as { dataIndex: number }[])[0].dataIndex;
            const text = (v: number | null) => (v === null ? "none" : whole.format(v));
            return tip(stamp.format(at(i)), [
              { color: color.ink, value: whole.format(series.actual[i]), label: "actual" },
              { color: color.model, value: text(point[i]), label: "forecast" },
              ...(low[i] === null ? [] : [{ value: `${text(low[i])}–${text(high[i])}`, label: "80% range" }]),
              { color: color.naive, value: text(series.naive[i]), label: "last week's value" },
            ]);
          },
        },
        xAxis: { type: "time", axisLine: { lineStyle: { color: color.axis } }, axisLabel: { color: color.soft, fontSize: 13, hideOverlap: true, formatter: { day: "{MMM} {d}", month: "{MMM} {d}", hour: "{H}:00" } }, splitLine: { show: false } } as never,
        yAxis: { type: "value", name: "Pickups per hour", nameTextStyle: { align: "left", padding: [0, 0, 0, -40], color: color.soft, fontSize: 13 }, nameGap: 12, axisLabel: { color: color.soft, fontSize: 13 }, splitLine: { lineStyle: { color: color.line } } },
        dataZoom: [
          { type: "inside", startValue: from, endValue: to + 23 * 3_600_000, zoomOnMouseWheel: "ctrl", moveOnMouseWheel: false },
          { type: "slider", bottom: 8, height: 34, borderColor: color.axis, fillerColor: "rgba(247,195,37,0.35)", handleStyle: { color: "#f7c325", borderColor: color.ink }, dataBackground: { lineStyle: { color: color.axis }, areaStyle: { color: color.line } }, labelFormatter: (v: number) => stamp.format(v) },
        ],
        series: [
          ...(showBand.checked ? [
            { ...line("low", low, "transparent"), ...invisible },
            { ...line("80% range", high.map((v, i) => (v === null ? null : v - low[i]!)), "#a9cbf4"), ...invisible, areaStyle: { color: color.model, opacity: 0.18 } },
          ] : []),
          ...(showNaive.checked ? [line("Last week's value", series.naive, color.naive, { lineStyle: { width: 1.5, color: color.naive } })] : []),
          line("Actual", series.actual, color.ink),
          line("Forecast", point, color.model),
        ],
      } as never);

      visible = () => {
        const [zoom] = instance.getOption().dataZoom as { startValue: number; endValue: number }[];
        const rows = series.actual.map((_, i) => i).filter((i) => at(i) >= zoom.startValue && at(i) <= zoom.endValue && point[i] !== null);
        const off = (values: (number | null)[]) => rows.reduce((a, i) => a + Math.abs(values[i]! - series.actual[i]), 0);
        const pickups = rows.reduce((a, i) => a + series.actual[i], 0);
        const inside = rows.filter((i) => series.actual[i] >= low[i]! && series.actual[i] <= high[i]!).length;
        $("#series-readout").textContent = pickups
          ? `In view: ${whole.format(pickups)} pickups. Error is ${whole.format((100 * off(point)) / pickups)}% of trips for the forecast and ${whole.format((100 * off(series.naive)) / pickups)}% for last week's value. ${whole.format((100 * inside) / rows.length)}% of hours fall inside the range.`
          : "No pickups in this period.";
        table($("#series-table"), `${zones[state.zone - 1].name}, pickups per hour`, ["Hour", "Actual", "Forecast", "Low", "High", "Last week"],
          rows.map((i) => [stamp.format(at(i)), series.actual[i], point[i], low[i], high[i], series.naive[i]]));
      };
      visible();
    };
  });
  let pending = 0;
  instance.on("datazoom", () => {
    clearTimeout(pending);
    pending = window.setTimeout(() => visible(), 150);
  });
  zone.addEventListener("change", () => state.setZone(Number(zone.value)));
  for (const control of [range, showNaive, showBand]) control.addEventListener("change", () => void update());
  return update;
}
