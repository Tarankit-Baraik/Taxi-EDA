// ECharts setup and theme, loaded only by pages and sections that draw charts.

import type { EChartsOption } from "echarts";
import { BarChart, CustomChart, HeatmapChart, LineChart, ParallelChart, ScatterChart } from "echarts/charts";
import {
  AriaComponent, DataZoomComponent, GridComponent, LegendPlainComponent, MarkAreaComponent, MarkLineComponent,
  ParallelComponent, TooltipComponent, VisualMapContinuousComponent,
} from "echarts/components";
import * as echarts from "echarts/core";
import { LabelLayout } from "echarts/features";
import { CanvasRenderer } from "echarts/renderers";
import { $, calm, hourLabel, onTheme, tip, token } from "./ui";

echarts.use([
  BarChart, CustomChart, HeatmapChart, LineChart, ParallelChart, ScatterChart, AriaComponent, DataZoomComponent, GridComponent,
  LegendPlainComponent, MarkAreaComponent, MarkLineComponent, ParallelComponent, TooltipComponent, VisualMapContinuousComponent, LabelLayout, CanvasRenderer,
]);

export type Option = EChartsOption;

/** Colours of the current theme. Each colour keeps one meaning on every page. */
export const colors = () => ({
  ink: token("ink"), soft: token("soft"), line: token("line"), axis: token("axis"), surface: token("plate"),
  /** 1-hour forecast */ model: token("amber"), /** 24-hour forecast */ day: token("blue"), /** last week's value */ base: token("base"),
});

export function axis(extra: object = {}) {
  const c = colors();
  return {
    axisLine: { lineStyle: { color: c.axis } }, axisTick: { show: false }, axisLabel: { color: c.soft, fontSize: 13 },
    nameTextStyle: { color: c.soft, fontSize: 13 }, splitLine: { lineStyle: { color: c.line } }, ...extra,
  } as object;
}
/** A value axis whose name reads as a caption over the plot. */
export const valueAxis = (name: string, extra: object = {}) =>
  axis({ type: "value", name, nameGap: 14, nameTextStyle: { align: "left", color: colors().soft, fontSize: 13, padding: [0, 0, 0, -38] }, axisLine: { show: false }, ...extra });
export const legend = (data: (string | object)[], extra: object = {}) => ({
  top: 0, left: 0, itemGap: 20, icon: "roundRect", itemWidth: 18, itemHeight: 4, selectedMode: false as const, data,
  textStyle: { color: colors().ink, fontSize: 14 }, ...extra,
});

/** A legend that repeats the shape of each mark. */
export const shapes = (rows: [name: string, icon: string][]) =>
  legend([], { icon: undefined, itemWidth: 12, itemHeight: 12, data: rows.map(([name, icon]) => ({ name, icon })) });

/** The value array behind a hovered mark. */
export const values = (p: unknown) => (p as { value: number[] }).value;
/** The position on the axis behind a hovered mark or column. */
export const indexOf = (p: unknown) => ((Array.isArray(p) ? p[0] : p) as { dataIndex: number }).dataIndex;
export const HOURS = Array.from({ length: 24 }, (_, h) => hourLabel(h));
/** Lines by hour of the day, with an optional fill under the first one. */
export function hourLines(caption: string, rows: { name: string; data: number[]; color: string }[], format: (v: number) => string, label: string, extra: object = {}, fill?: object): Option {
  return {
    grid: { left: 40, right: 12, top: rows.length > 1 ? 62 : 34, bottom: 26 }, ...(rows.length > 1 ? { legend: legend(rows.map((r) => r.name)) } : {}),
    tooltip: { trigger: "axis", formatter: (p) => { const h = indexOf(p); return tip(HOURS[h], rows.map((r) => ({ color: r.color, value: format(r.data[h]), label: rows.length > 1 ? `${label}, ${r.name.toLowerCase()}` : label }))); } },
    xAxis: axis({ type: "category", boundaryGap: false, data: HOURS }), yAxis: valueAxis(caption, extra),
    series: rows.map((r, i) => ({
      name: r.name, type: "line", showSymbol: false, smooth: 0.3, data: r.data, lineStyle: { width: 2.5, color: r.color }, itemStyle: { color: r.color }, emphasis: { disabled: true },
      ...(fill && !i ? { areaStyle: { color: fill, opacity: 0.75 } } : {}),
    })),
  } as Option;
}
/** A vertical fade of the taxi yellow, for filled shapes. */
export const fade = () => ({
  type: "linear" as const, x: 0, y: 0, x2: 0, y2: 1,
  colorStops: [{ offset: 0, color: token("seq-4") }, { offset: 1, color: token("seq-1") }],
});
/** A colour key under a heatmap. */
export const key = (min: number, max: number, text: [string, string], color: string[]) => ({
  min, max, text, orient: "horizontal" as const, left: 0, bottom: 0, itemHeight: 160, itemWidth: 12, inRange: { color }, textStyle: { color: colors().soft, fontSize: 13 },
});

/** A chart that is created when the reader gets near it, and redrawn when the theme changes. */
export function chart(selector: string, option: () => Option, setup?: (instance: echarts.ECharts) => void) {
  const element = $(selector);
  let instance: echarts.ECharts | undefined;
  const draw = (replace = true, still = calm) => {
    if (!instance) return;
    const o = option(), c = colors(), grid = o.grid as { top: number } | undefined;
    // On a phone a long legend takes two lines, so the plot starts lower.
    const wraps = o.legend && grid && element.clientWidth < 480;
    instance.setOption({
      useUTC: true, // the data holds New York wall-clock hours, stored without a zone
      textStyle: { fontFamily: "'Archivo Variable', system-ui, sans-serif", color: c.ink },
      animation: !still, animationDuration: 450, animationDurationUpdate: 300, animationEasing: "cubicOut", animationEasingUpdate: "cubicOut",
      ...o, aria: { enabled: true, ...(o.aria as object) },
      ...(wraps ? { grid: { ...grid, top: grid.top + 26 } } : {}),
      tooltip: {
        confine: true, borderWidth: 1, borderColor: c.line, backgroundColor: token("surface"), padding: 10, transitionDuration: 0.1,
        extraCssText: "border-radius:10px;box-shadow:var(--lift)", textStyle: { color: c.ink, fontSize: 14 }, ...(o.tooltip as object),
      },
    }, { notMerge: replace });
  };
  const near = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    near.disconnect();
    instance = echarts.init(element);
    new ResizeObserver(() => { instance!.resize(); }).observe(element);
    setup?.(instance);
    draw();
  }, { rootMargin: "300px" });
  near.observe(element);
  onTheme(element, () => draw(true, true));
  return { draw, get instance() { return instance; } };
}
