// Small DOM helpers, number formats, the chart theme and the table view behind each chart.

import { BarChart, HeatmapChart, LineChart, MapChart, ScatterChart } from "echarts/charts";
import {
  AriaComponent, DataZoomComponent, GeoComponent, GridComponent, LegendComponent,
  MarkLineComponent, TooltipComponent, VisualMapComponent,
} from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsOption } from "echarts";

echarts.use([
  BarChart, HeatmapChart, LineChart, MapChart, ScatterChart, AriaComponent, DataZoomComponent,
  GeoComponent, GridComponent, LegendComponent, MarkLineComponent, TooltipComponent,
  VisualMapComponent, CanvasRenderer,
]);
export { echarts };

export const color = {
  ink: "#191919", soft: "#5c5c5c", line: "#e7e7e7", axis: "#c2c2c2", surface: "#ffffff",
  model: "#257de0", naive: "#f47230", third: "#00b894", muted: "#9c9c9c",
};
/** Light to dark, for amounts. */
export const sequential = ["#f3f3f3", "#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#1b64be", "#0e3d7e"];
/** Blue is too low, red is too high, grey is close to zero. */
export const diverging = ["#1b64be", "#6aabf1", "#cce3fd", "#efefef", "#fbd0cd", "#f08a86", "#c93233"];

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const twoDecimals = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
export const one = (n: number) => oneDecimal.format(n);
export const two = (n: number) => twoDecimals.format(n);
export const signed = (n: number, format = one) => (n > 0 ? "+" : n < 0 ? "−" : "") + format(Math.abs(n));
export const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;

export function $<T extends HTMLElement = HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element ${selector}`);
  return element;
}

/** Create an element. Strings become text nodes, so data is never parsed as HTML. */
export function el(tag: string, attributes: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElement {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

export function options(select: HTMLSelectElement, items: [value: string, label: string][], selected?: string): void {
  select.replaceChildren(...items.map(([value, label]) => new Option(label, value, false, value === selected)));
}

type Cell = string | number | null;

export function table(target: HTMLElement, caption: string, head: string[], rows: Cell[][]): void {
  const body = rows.map((row) =>
    el("tr", {}, ...row.map((cell, i) =>
      i === 0 ? el("th", { scope: "row" }, String(cell ?? "–")) : el("td", {}, String(cell ?? "–")))));
  target.replaceChildren(
    el("table", {},
      el("caption", {}, el("span", {}, caption)),
      el("thead", {}, el("tr", {}, ...head.map((h) => el("th", { scope: "col" }, h)))),
      el("tbody", {}, ...body)),
  );
}

/** Tooltip body: the value leads, a short stroke of the series colour identifies it. */
export function tip(title: string, rows: { color?: string; value: string; label: string }[]): HTMLElement {
  return el("div", { class: "tip" }, el("strong", {}, title),
    ...rows.map((r) => el("div", {},
      el("i", { style: `background:${r.color ?? "transparent"}` }), el("b", {}, r.value), ` ${r.label}`)));
}

export const axisStyle = {
  axisLine: { lineStyle: { color: color.axis } },
  axisTick: { show: false },
  axisLabel: { color: color.soft, fontSize: 13 },
  nameTextStyle: { color: color.soft, fontSize: 13 },
  splitLine: { lineStyle: { color: color.line } },
};

const base: EChartsOption = {
  textStyle: { fontFamily: "'Overpass Variable', system-ui, sans-serif", color: color.ink },
  animationDuration: 200,
  animationDurationUpdate: 200,
  aria: { enabled: true },
};
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

export function chart(selector: string) {
  const element = $(selector);
  const instance = echarts.init(element);
  new ResizeObserver(() => instance.resize()).observe(element);
  return {
    instance,
    draw(option: EChartsOption, replace = true) {
      // On a phone the legend takes two lines, so the plot starts lower.
      const grid = option.grid as { top: number } | undefined;
      const wraps = option.legend && grid && element.clientWidth < 480;
      instance.setOption(
        {
          ...base, ...option, animation: !reducedMotion,
          ...(wraps ? { grid: { ...grid, top: grid.top + 42 } } : {}),
          tooltip: { confine: true, borderColor: color.axis, padding: 10, textStyle: { color: color.ink, fontSize: 14 }, ...(option.tooltip as object) },
        },
        { notMerge: replace },
      );
    },
  };
}

/** Run an async update; only the latest call may draw, and failures are shown where they happen. */
export function latest(section: string, update: () => Promise<(() => void) | void>): () => Promise<void> {
  let turn = 0;
  const host = $(section);
  const message = host.querySelector<HTMLElement>(".status")!;
  return async () => {
    const mine = ++turn;
    host.setAttribute("aria-busy", "true");
    try {
      const draw = await update();
      if (mine !== turn) return;
      draw?.();
      message.textContent = "";
    } catch (error) {
      if (mine !== turn) return;
      console.error(error);
      message.textContent = `This chart could not load: ${(error as Error).message}. Check your connection and reload the page.`;
    }
    host.removeAttribute("aria-busy");
  };
}
