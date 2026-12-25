// One zone hour by hour: actual, forecast, 80% range and last week. Shared by the home and forecast pages.

import { chart, colors, legend, type Option, valueAxis, axis } from "./chart";
import { type Horizon, load, type Series } from "./data";
import { tip, whole } from "./ui";

const HOUR = 3_600_000;
export const stamp = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", timeZone: "UTC" });
export const hourAt = (series: Series, i: number) => Date.parse(`${series.start}Z`) + i * HOUR;

export function seriesOption(series: Series, horizon: Horizon, show: { naive: boolean; band: boolean }, window: [number, number], slider: boolean): Option {
  const c = colors(), { point, low, high } = series[horizon], at = (i: number) => hourAt(series, i);
  const forecastColor = horizon === "h1" ? c.model : c.day;
  const line = (name: string, data: (number | null)[], stroke: string, extra: object = {}) => ({
    name, type: "line", showSymbol: false, data: data.map((v, i) => [at(i), v]), lineStyle: { width: 2, color: stroke },
    itemStyle: { color: stroke }, emphasis: { disabled: true }, ...extra,
  });
  const hidden = { silent: true, symbol: "none", stack: "band", lineStyle: { opacity: 0 } };
  const text = (v: number | null) => (v === null ? "none" : whole.format(v));
  return {
    grid: { left: 44, right: 12, top: 62, bottom: slider ? 84 : 30 },
    legend: legend(["Actual", "Forecast", ...(show.naive ? ["Last week's value"] : []), ...(show.band ? [{ name: "80% range", itemStyle: { opacity: 0.35 } }] : [])]),
    tooltip: {
      trigger: "axis",
      formatter: (p: unknown) => {
        const i = (p as { dataIndex: number }[])[0].dataIndex;
        return tip(stamp.format(at(i)), [
          { color: c.ink, value: whole.format(series.actual[i]), label: "actual" }, { color: forecastColor, value: text(point[i]), label: "forecast" },
          ...(low[i] === null ? [] : [{ value: `${text(low[i])} to ${text(high[i])}`, label: "80% range" }]),
          { color: c.base, value: text(series.naive[i]), label: "last week's value" },
        ]);
      },
    },
    xAxis: axis({ type: "time", splitLine: { show: false }, axisLabel: { color: c.soft, fontSize: 13, hideOverlap: true, formatter: { day: "{MMM} {d}", month: "{MMM} {d}", hour: "{H}:00" } } }),
    yAxis: valueAxis("Pickups per hour"),
    dataZoom: [
      { type: "inside", startValue: window[0], endValue: window[1], zoomOnMouseWheel: slider ? "ctrl" : false, moveOnMouseWheel: false, moveOnMouseMove: slider, preventDefaultMouseMove: slider },
      ...(slider ? [{
        type: "slider", bottom: 8, height: 34, borderColor: c.line, fillerColor: "rgba(255,200,0,.22)", handleStyle: { color: c.model, borderColor: c.ink },
        moveHandleStyle: { color: c.axis }, dataBackground: { lineStyle: { color: c.axis }, areaStyle: { color: c.line } },
        selectedDataBackground: { lineStyle: { color: c.model }, areaStyle: { color: c.model } }, textStyle: { color: c.soft }, labelFormatter: (v: number) => stamp.format(v),
      }] : []),
    ],
    series: [
      ...(show.band ? [
        line("low", low, "transparent", hidden),
        line("80% range", high.map((v, i) => (v === null ? null : v - low[i]!)), forecastColor, { ...hidden, areaStyle: { color: forecastColor, opacity: 0.2 } }),
      ] : []),
      ...(show.naive ? [line("Last week's value", series.naive, c.base, { lineStyle: { width: 1.5, color: c.base, type: [5, 4] } })] : []),
      line("Actual", series.actual, c.ink, slider ? {} : {
        markArea: {
          silent: true, itemStyle: { color: c.model, opacity: 0.1 }, label: { color: c.ink, fontSize: 13, position: "insideTop" },
          data: [[{ name: "Thanksgiving", xAxis: Date.parse("2025-11-27T00:00Z") }, { xAxis: Date.parse("2025-11-28T00:00Z") }]],
        },
      }),
      line("Forecast", point, forecastColor),
    ],
  } as Option;
}

/** A fixed week without controls, for the story on the home page. */
export async function weekChart(selector: string, zone: number, from: string, to: string): Promise<void> {
  const series = await load<Series>(`series/${zone}.json`);
  const window: [number, number] = [Date.parse(`${from}T00:00Z`), Date.parse(`${to}T23:00Z`)];
  chart(selector, () => seriesOption(series, "h1", { naive: true, band: false }, window, false));
}
