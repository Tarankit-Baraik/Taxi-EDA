// DOM helpers, number formats, theme and tooltip. No chart library here, so the first page stays light.

import type { Zone } from "./data";

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const twoDecimals = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
export const one = (n: number) => oneDecimal.format(n);
export const two = (n: number) => twoDecimals.format(n);
export const signed = (n: number, format = one) => (n > 0 ? "+" : n < 0 ? "−" : "") + format(Math.abs(n));
export const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
export const longDate = (date: string) =>
  new Date(`${date}T00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
export const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

export function $<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T {
  const element = root.querySelector<T>(selector);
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

export function svg(tag: string, attributes: Record<string, string | number> = {}, ...children: (Node | string)[]): SVGElement {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  node.append(...children);
  return node;
}

export function options(select: HTMLSelectElement, items: [value: string, label: string][], selected?: string): void {
  const list = items.map(([value, label]) => new Option(label, value, false, value === selected));
  // Only a box inside the menu can carry a styled scrollbar. Browsers without styled menus need the plain options.
  select.replaceChildren(...(CSS.supports("appearance", "base-select") ? [el("div", { class: "menu" }, ...list)] : list));
}

/** Zones that have a forecast, by name, for a select box. */
export const zoneOptions = (zones: Zone[]) => zones.filter((z) => z.modelled)
  .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id)
  .map((z): [string, string] => [String(z.id), `${z.name}, ${z.borough}`]);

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

/** Large figures with a caption each. */
export function facts(target: string, rows: [value: string, label: string][]): void {
  $(target).replaceChildren(...rows.map(([value, label]) => el("div", {}, el("dt", {}, label), el("dd", {}, value))));
}

/** Horizontal bars from zero. Dark bars mark the case to compare against. */
export function bars(title: string, rows: { label: string; value: number; text: string; dark?: boolean }[]): HTMLElement {
  const most = Math.max(...rows.map((r) => r.value));
  return el("div", {}, el("h3", {}, title), ...rows.map((r) =>
    el("p", { class: r.dark ? "dark" : "", style: `--share:${r.value / most}` }, el("span", {}, r.label), el("i"), el("b", {}, r.text))));
}

/** Radio buttons as one segmented control. */
export function segments(target: string, name: string, items: string[], pick: () => void, first = 0): void {
  $(target).append(...items.map((label, i) => {
    const input = el("input", { type: "radio", name, value: String(i), ...(i === first ? { checked: "" } : {}) });
    input.addEventListener("change", pick);
    return el("label", {}, input, el("span", {}, label));
  }));
}

/** Tooltip body: the value leads, a short stroke of the series colour identifies it. */
export function tip(title: string, rows: { color?: string; value: string; label: string }[]): HTMLElement {
  return el("div", { class: "tip" }, el("strong", {}, title),
    ...rows.map((r) => el("div", {},
      el("i", { style: `background:${r.color ?? "transparent"}` }), el("b", {}, r.value), ` ${r.label}`)));
}

/** A tooltip that follows the pointer inside `host`, for the hand-drawn charts. */
export function floatingTip(host: HTMLElement) {
  const box = el("div", { class: "floating", hidden: "" });
  host.append(box);
  return (at: { x: number; y: number } | null, content?: HTMLElement) => {
    box.hidden = !at;
    if (!at || !content) return;
    box.replaceChildren(content);
    const x = Math.min(Math.max(at.x + 14, 4), host.clientWidth - box.offsetWidth - 4);
    const y = at.y + 18 + box.offsetHeight > host.clientHeight ? at.y - box.offsetHeight - 12 : at.y + 18;
    box.style.transform = `translate(${x}px, ${y}px)`;
  };
}

export const checked = (name: string) => $<HTMLInputElement>(`input[name="${name}"]:checked`).value;

const tokens = new Map<string, string>();
/** Read a colour token of the current theme. Kept until the theme changes, because each reading makes the browser restyle the page. */
export function token(name: string): string {
  if (!tokens.has(name)) tokens.set(name, getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim());
  return tokens.get(name)!;
}
/** Amounts, from none to most: the bins of the map and every heatmap. */
export const ramp = () => [0, 1, 2, 3, 4, 5, 6].map((i) => token(`seq-${i}`));
/** Red and pink are too low, yellow is too high, the pale middle is close to zero. */
export const poles = () => [0, 1, 2, 3, 4, 5, 6].map((i) => token(`div-${i}`));

const repaints: { visible(): boolean; run(now: boolean): void; settle(): void }[] = [];
/** Repaint a drawing after a theme change: at once on the screen, after the fade just outside it, otherwise when the reader comes back. */
export function onTheme(host: Element, run: () => void): void {
  let near = false, stale = false;
  const refresh = () => { if (near && stale) { stale = false; run(); } };
  new IntersectionObserver((entries) => { near = entries.at(-1)!.isIntersecting; refresh(); }, { rootMargin: "200px" }).observe(host);
  repaints.push({
    visible: () => { const { top, bottom } = host.getBoundingClientRect(); return bottom > 0 && top < innerHeight; },
    run: (now) => { stale = !now; if (now) run(); },
    settle: refresh,
  });
}

const root = document.documentElement, toggle = $<HTMLButtonElement>(".daynight");
const mark = () => toggle.setAttribute("aria-label", root.dataset.theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
mark();
toggle.addEventListener("click", () => {
  const swap = () => {
    const seen = repaints.map((r) => r.visible()); // measured first, while the layout is still valid
    root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    tokens.clear();
    localStorage.setItem("theme", root.dataset.theme);
    mark();
    repaints.forEach((r, i) => r.run(seen[i]));
  };
  const settle = () => { root.classList.remove("theming"); for (const r of repaints) r.settle(); };
  if (calm || !document.startViewTransition) { swap(); return settle(); }
  // Two still pictures fade into each other, so the graphics card does all the work.
  root.classList.add("theming");
  const fade = document.startViewTransition(swap);
  fade.ready.catch(() => {}); // a second click or a new page skips the fade, and the theme still changes
  void fade.finished.finally(settle);
});

/** The 2D/3D switch and the A and D keys of a drawing. The keys act on the drawing in the middle of the screen. */
export function viewButtons(root: string, host: HTMLElement, flatten: (flat: boolean) => void, turn: (by: number) => void): void {
  const button = (name: string) => $<HTMLButtonElement>(`${root} [data-map=${name}]`);
  const tilt = button("tilt"), turns: Record<string, HTMLButtonElement> = { a: button("a"), d: button("d") };
  let flat = false;
  tilt.addEventListener("click", () => {
    flat = !flat;
    tilt.textContent = flat ? "3D" : "2D";
    tilt.setAttribute("aria-label", flat ? "3D, show heights" : "2D, show it flat");
    turns.a.disabled = turns.d.disabled = flat;
    flatten(flat);
  });
  turns.a.addEventListener("click", () => turn(-1));
  turns.d.addEventListener("click", () => turn(1));
  addEventListener("keydown", (e) => {
    const { top, bottom } = host.getBoundingClientRect(), middle = innerHeight / 2;
    if (e.ctrlKey || e.metaKey || e.altKey || top > middle || bottom < middle) return;
    if ((e.target as Element).matches("select, option, input[type=date]")) return; // letters pick an entry there
    turns[e.key.toLowerCase()]?.click();
  });
}

/** Run part of a page. A failure is reported in its own section, so one missing file never blanks the page. */
export async function start(section: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    console.error(error);
    $(section).prepend(el("p", { class: "status", role: "alert" },
      `This section could not load: ${(error as Error).message}. Check your connection and reload the page.`));
  }
}

/** Load a section only when the reader gets near it. */
export function whenNear(selector: string, run: () => Promise<void>): void {
  const watcher = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    watcher.disconnect();
    void start(selector, run);
  }, { rootMargin: "1400px" });
  watcher.observe($(selector));
}
