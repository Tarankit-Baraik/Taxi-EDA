// New York as an extruded map: every taxi zone rises with its value. Plain canvas, drawn only when something changes.

import type { Zone } from "./data";
import { $, calm, el, floatingTip, onTheme, token, viewButtons } from "./ui";

type Ring = Float64Array;
interface Shape { rings: Ring[]; path: Path2D; box: [number, number, number, number]; center: [number, number] }
export interface Arc { from: number; to: number; weight: number }
interface Look { color: string; height: number }
/** What the reader looks at: the map point in the middle of the free space, and from where. */
interface Camera { x: number; y: number; zoom: number; turn: number; tilt: number }
interface Settings {
  /** Free space around the map that panels cover, in pixels. */
  insets?: () => { left: number; right: number; top: number; bottom: number };
  tooltip: (zone: Zone) => HTMLElement;
  onSelect?: (zone: Zone) => void;
}

const TURN = (-18 * Math.PI) / 180; // leans Manhattan upright, so its towers do not hide each other
const TILT = 0.62;
const VIEW: [number, number, number, number] = [-74.03, 40.69, -73.85, 40.83]; // the busy core fills the first view

function place(lon: number, lat: number): [number, number] {
  const x = (lon + 73.94) * 0.758 * 100, y = -(lat - 40.73) * 100;
  return [x * Math.cos(TURN) - y * Math.sin(TURN), x * Math.sin(TURN) + y * Math.cos(TURN)];
}
const corners = [[0, 1], [2, 1], [0, 3], [2, 3]].map(([a, b]) => place(VIEW[a], VIEW[b]));
const span = (axis: 0 | 1) => Math.max(...corners.map((c) => c[axis])) - Math.min(...corners.map((c) => c[axis]));
// Looks at Queens Boulevard, so Manhattan stands left of the middle, next to the city panel.
const [HOME_X, HOME_Y] = place(-73.9, 40.748), HOME: Camera = { x: HOME_X, y: HOME_Y, zoom: 1, turn: 0, tilt: 1 };

// Between two side panels the first view reaches from the Hudson to the far runways of JFK, so no tower hides behind a panel.
const WIDE_X = 5.5, WIDE_SPAN = 23;

const shades = new Map<string, string>(); // a few dozen: the steps of the colour scales in light and shade
/** Shadows of yellow go brown and shadows of blue go navy. Plain black would turn the yellow olive. */
export function shade(hex: string, by: number): string {
  const key = hex + by, known = shades.get(key);
  if (known) return known;
  const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255], dark = c[2] > c[0] ? [8, 20, 60] : [92, 34, 0];
  const mixed = `rgb(${c.map((v, i) => Math.round(v + (dark[i] - v) * by)).join()})`;
  shades.set(key, mixed);
  return mixed;
}

export class City {
  private canvas = el("canvas", { "aria-hidden": "true" }) as HTMLCanvasElement;
  private pen = this.canvas.getContext("2d")!;
  private shapes: Shape[];
  private land = new Path2D();
  private corners: Float64Array;
  private order: number[];
  private looks: Look[];
  private target: Look[];
  private from: number[] = [];
  private began = 0;
  private frame = 0;
  private last = 0;
  private view = { ...HOME };
  private goal = { ...HOME };
  private middle: [number, number] = [0, 0];
  private free = 0;
  private sides = [0, 0];
  private fit = 1;
  /** Width and height of the host, and half the label. Kept, because reading them during a frame makes the browser lay out the page. */
  private size = [0, 0];
  private pinHalf = 0;
  private hover = -1;
  private pin = el("div", { class: "pin", hidden: "" });
  private tipAt: ReturnType<typeof floatingTip>;
  selected = -1;
  arcs: Arc[] = [];
  pinText = "";

  constructor(private host: HTMLElement, private zones: Zone[], geojson: any, private settings: Settings) {
    this.shapes = geojson.features.map((f: any) => {
      const polygons: number[][][][] = f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [f.geometry.coordinates];
      const path = new Path2D(), box: Shape["box"] = [1e9, 1e9, -1e9, -1e9];
      let largest = 0, center: [number, number] = [0, 0];
      const rings = polygons.flat().map((ring) => {
        const flat = new Float64Array(ring.length * 2);
        let area = 0, cx = 0, cy = 0;
        ring.forEach(([lon, lat], i) => {
          const [x, y] = place(lon, lat);
          flat[2 * i] = x; flat[2 * i + 1] = y;
          i ? path.lineTo(x, y) : path.moveTo(x, y);
          box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
          if (!i) return;
          const cross = flat[2 * i - 2] * y - x * flat[2 * i - 1];
          area += cross; cx += (flat[2 * i - 2] + x) * cross; cy += (flat[2 * i - 1] + y) * cross;
        });
        path.closePath();
        if (Math.abs(area) > largest) { largest = Math.abs(area); center = [cx / (3 * area), cy / (3 * area)]; }
        return area < 0 ? flat : reverse(flat);
      });
      return { rings, path, box, center };
    });
    for (const { path } of this.shapes) this.land.addPath(path);
    this.corners = new Float64Array(Math.max(...this.shapes.flatMap((s) => s.rings.map((r) => r.length))));
    this.order = this.shapes.map((_, i) => i);
    this.looks = this.shapes.map(() => ({ color: token("seq-0"), height: 0 }));
    this.target = this.looks;
    this.view = this.home(); this.goal = this.home();
    host.prepend(this.canvas);
    host.append(this.pin);
    this.tipAt = floatingTip(host);
    new ResizeObserver(() => { this.measure(); this.redraw(); }).observe(host);
    this.listen();
  }

  /** All zones, from the closest to the farthest. */
  nearest(index: number): number[] {
    const [x, y] = this.shapes[index].center, far = (i: number) => Math.hypot(this.shapes[i].center[0] - x, this.shapes[i].center[1] - y);
    return this.shapes.map((_, i) => i).sort((a, b) => far(a) - far(b));
  }

  /** Move every zone to a new colour and height (0 to 1). */
  show(looks: Look[], still = calm): void {
    this.from = (still ? looks : this.looks).map((l) => l.height);
    this.target = looks;
    this.began = still ? -Infinity : performance.now();
    this.measure();
    this.redraw();
  }

  redraw(): void {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame((now) => this.draw(now));
  }

  /** Zoom around a point of the screen, which stays where it is. */
  zoomBy(factor: number, at = this.middle, still = false): void {
    const zoom = Math.min(Math.max(this.goal.zoom * factor, 0.6), 8), [dx, dy] = this.world(at[0] - this.middle[0], at[1] - this.middle[1]);
    const k = this.view.zoom / this.goal.zoom * (1 - this.goal.zoom / zoom);
    this.aim({ zoom, x: this.goal.x + dx * k, y: this.goal.y + dy * k }, still);
  }
  turnBy(steps: number): void { this.aim({ turn: this.goal.turn + (steps * Math.PI) / 12 }); }
  flatten(flat: boolean): void { this.aim(flat ? { tilt: 0, turn: 0 } : { tilt: 1 }); }
  reset(): void { this.aim({ ...this.home(), tilt: this.goal.tilt }); }
  /** Step a little closer to one zone. */
  focus(index: number): void {
    const [x, y] = this.shapes[index].center;
    this.aim({ x, y, zoom: Math.max(this.goal.zoom, 1.4) });
  }

  private home(): Camera { return { ...HOME, x: this.settings.insets?.().left ? WIDE_X : HOME_X }; }
  private aim(change: Partial<Camera>, still = calm): void {
    const goal = Object.assign(this.goal, change);
    // The map has a border: the middle of the screen stays within 1.5 km of a zone, and closer when zoomed in.
    const far = (s: Shape) => Math.hypot(s.center[0] - goal.x, s.center[1] - goal.y), near = this.shapes.reduce((a, b) => (far(b) < far(a) ? b : a));
    const pull = 1 - Math.min(this.free / 3 / (this.fit * goal.zoom), 1.35) / far(near);
    if (pull > 0) { goal.x += (near.center[0] - goal.x) * pull; goal.y += (near.center[1] - goal.y) * pull; }
    if (still) this.view = { ...goal };
    this.redraw();
  }

  /** Find the space that the panels leave free. */
  private measure(): void {
    this.size = [this.host.clientWidth, this.host.clientHeight];
    const i = this.settings.insets?.() ?? { left: 0, right: 0, top: 0, bottom: 0 }, w = this.size[0] - i.left - i.right, h = this.size[1] - i.top - i.bottom;
    this.middle = [i.left + w / 2, i.top + h / 2 + 20];
    this.free = Math.min(w, h); this.sides = [i.left, i.right];
    this.fit = Math.min(w / (i.left ? WIDE_SPAN : span(0)), h / (span(1) * 0.8));
  }
  private squash() { return 1 - (1 - TILT) * this.view.tilt; }
  /** Screen = matrix × map point, as the six numbers of a canvas transform. */
  private matrix(): [number, number, number, number, number, number] {
    const { x, y, zoom, turn } = this.view, s = this.fit * zoom, q = s * this.squash(), cos = Math.cos(turn), sin = Math.sin(turn);
    return [s * cos, q * sin, -s * sin, q * cos, this.middle[0] - s * (cos * x - sin * y), this.middle[1] - q * (sin * x + cos * y)];
  }
  private project([x, y]: [number, number], [a, b, c, d, e, f] = this.matrix()): [number, number] {
    return [a * x + c * y + e, b * x + d * y + f];
  }
  /** A step on the screen as a step on the map. */
  private world(dx: number, dy: number): [number, number] {
    const { zoom, turn } = this.view, s = this.fit * zoom, x = dx / s, y = dy / (s * this.squash()), cos = Math.cos(turn), sin = Math.sin(turn);
    return [cos * x + sin * y, cos * y - sin * x];
  }
  private lift(i: number): number {
    return this.looks[i].height * Math.min(this.size[1] * 0.2, 170) * Math.sqrt(this.view.zoom) * this.view.tilt;
  }

  private draw(now: number): void {
    const [w, h] = this.size;
    if (!w || !h) return;
    // Sharp enough on phones without asking weak GPUs for three times the pixels.
    const dpr = Math.min(devicePixelRatio, navigator.hardwareConcurrency <= 4 ? 1.5 : 2);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    }
    const t = Math.min((now - this.began) / 520, 1), ease = 1 - (1 - t) ** 3;
    this.looks = this.target.map((l, i) => ({ color: l.color, height: (this.from[i] ?? 0) + (l.height - (this.from[i] ?? 0)) * ease }));
    // The camera glides to its goal, and a new goal can take over at any moment.
    const glide = 1 - Math.exp(-Math.min(now - this.last, 50) / 90);
    let moving = false;
    for (const k of Object.keys(HOME) as (keyof Camera)[]) {
      const gap = this.goal[k] - this.view[k];
      if (Math.abs(gap) < 0.0005) this.view[k] = this.goal[k];
      else { this.view[k] += gap * glide; moving = true; }
    }
    this.last = now;

    const pen = this.pen, m = this.matrix(), [a, b, c, d, e, f] = m, s = Math.hypot(a, c), { tilt, zoom } = this.view;
    const at = (up: number) => pen.setTransform(dpr * a, dpr * b, dpr * c, dpr * d, dpr * e, dpr * (f - up));
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // The city stands on a slab, so the land has an edge at the water.
    const slab = 9 * tilt * Math.sqrt(zoom);
    if (slab > 0.5) {
      at(-slab); pen.fillStyle = token("slab"); pen.fill(this.land, "evenodd");
    }
    const deep = this.shapes.map(({ center: [x, y] }) => b * x + d * y);
    this.order.sort((i, j) => deep[i] - deep[j]);
    const edge = token("map-edge"), ink = token("ink"), glow = Number(token("wall-glow"));
    for (const i of this.order) {
      const { rings, path, box } = this.shapes[i], up = this.lift(i), color = this.looks[i].color;
      const [x, y] = this.project([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], m), reach = (s * Math.hypot(box[2] - box[0], box[3] - box[1])) / 2;
      if (x + reach < 0 || x - reach > w || y + reach < 0 || y - reach - up > h) continue;
      if (up > 0.8) {
        pen.setTransform(dpr, 0, 0, dpr, 0, 0);
        const bottom = y + reach * this.squash(), walls = [new Path2D(), new Path2D()], p = this.corners;
        for (const r of rings) {
          for (let k = 0; k < r.length; k += 2) { p[k] = a * r[k] + c * r[k + 1] + e; p[k + 1] = b * r[k] + d * r[k + 1] + f; }
          for (let k = 2; k < r.length; k += 2) {
            if (p[k] <= p[k - 2]) continue; // faces away from the reader
            // Neighbouring walls on the same side are drawn as one piece.
            const side = Number(p[k + 1] <= p[k - 1]), from = k - 2;
            while (k + 2 < r.length && p[k + 2] > p[k] && Number(p[k + 3] <= p[k + 1]) === side) k += 2;
            const wall = walls[side];
            wall.moveTo(p[from], p[from + 1]);
            for (let j = from + 2; j <= k; j += 2) wall.lineTo(p[j], p[j + 1]);
            for (let j = k; j >= from; j -= 2) wall.lineTo(p[j], p[j + 1] - up);
            wall.closePath();
          }
        }
        for (const side of [0, 1]) { // 0 faces west and stays in shade, 1 faces the morning sun
          if (up > 14) {
            const wall = pen.createLinearGradient(0, bottom, 0, bottom - up - 10);
            wall.addColorStop(0, shade(color, side ? 0.3 + glow : 0.55 + glow)); wall.addColorStop(1, shade(color, side ? 0.1 : 0.3));
            pen.fillStyle = wall;
          } else pen.fillStyle = shade(color, side ? 0.18 : 0.38);
          pen.fill(walls[side]);
        }
      }
      at(up);
      pen.fillStyle = color; pen.fill(path, "evenodd");
      const strong = i === this.selected || i === this.hover;
      pen.lineWidth = (strong ? 2.2 : 0.6) / s; pen.strokeStyle = strong ? ink : edge; pen.stroke(path);
    }
    if (this.arcs.length) this.drawArcs(dpr, ease, m);
    this.placePin();
    if (t < 1 || moving) this.redraw();
  }

  private drawArcs(dpr: number, progress: number, m: ReturnType<City["matrix"]>): void {
    const pen = this.pen, most = Math.max(...this.arcs.map((a) => a.weight)), line = token("arc"), tail = token("arc-tail");
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    pen.lineCap = "round";
    for (const { from, to, weight } of [...this.arcs].reverse()) {
      const [x1, y1] = this.project(this.shapes[from].center, m), [x2, y2] = this.project(this.shapes[to].center, m);
      const rise = Math.hypot(x2 - x1, y2 - y1) * 0.42 * (0.35 + 0.65 * this.view.tilt) + 6, cx = (x1 + x2) / 2, cy = (y1 + y2) / 2 - rise * 1.6;
      const share = Math.sqrt(weight / most), color = pen.createLinearGradient(x1, y1, x2 + 0.1, y2);
      color.addColorStop(0, tail); color.addColorStop(1, line);
      pen.strokeStyle = color; pen.globalAlpha = 0.35 + 0.65 * share; pen.lineWidth = 0.8 + 4 * share;
      pen.beginPath(); pen.moveTo(x1, y1);
      const steps = 22, stop = Math.max(1, Math.round(steps * progress));
      for (let k = 1; k <= stop; k++) {
        const t = k / steps, u = 1 - t;
        pen.lineTo(u * u * x1 + 2 * u * t * cx + t * t * x2, u * u * y1 + 2 * u * t * cy + t * t * y2);
      }
      pen.stroke();
      if (progress === 1) { pen.fillStyle = line; pen.beginPath(); pen.arc(x2, y2, 1.6 + 2 * share, 0, 7); pen.fill(); }
    }
    pen.globalAlpha = 1;
  }

  private placePin(): void {
    this.pin.hidden = this.selected < 0 || !this.pinText;
    if (this.pin.hidden) return;
    if (this.pin.textContent !== this.pinText) { this.pin.textContent = this.pinText; this.pinHalf = this.pin.offsetWidth / 2 + 4; }
    const [x, y] = this.project(this.shapes[this.selected].center), half = this.pinHalf;
    // Near the edge of a phone or a panel the label moves aside, so its name stays whole.
    const from = this.sides[0], to = this.size[0] - this.sides[1], left = x < from || x > to ? x : Math.min(Math.max(x, from + half), to - half);
    this.pin.style.transform = `translate(${left}px, ${y - this.lift(this.selected) - 12}px) translate(-50%, -100%)`;
  }

  /** The front-most zone under a point, counting roofs and walls. */
  private hit(x: number, y: number): number {
    this.pen.setTransform(1, 0, 0, 1, 0, 0);
    for (let n = this.order.length - 1; n >= 0; n--) {
      const i = this.order[n], { box, path } = this.shapes[i], up = this.lift(i);
      for (let d = up; ; d -= 6) {
        const [dx, dy] = this.world(x - this.middle[0], y - this.middle[1] + Math.max(d, 0)), wx = this.view.x + dx, wy = this.view.y + dy;
        if (wx >= box[0] && wx <= box[2] && wy >= box[1] && wy <= box[3] && this.pen.isPointInPath(path, wx, wy, "evenodd")) return i;
        if (d <= 0) break;
      }
    }
    return -1;
  }

  private listen(): void {
    onTheme(this.host, () => this.redraw());
    const c = this.canvas, down = new Map<number, [number, number]>();
    let moved = 0;
    const point = (e: PointerEvent | WheelEvent): [number, number] => {
      const r = c.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const over = (i: number, at: [number, number]) => {
      if (i !== this.hover) { this.hover = i; this.redraw(); }
      c.style.cursor = i >= 0 && this.zones[i].modelled ? "pointer" : "grab";
      i >= 0 ? this.tipAt({ x: at[0], y: at[1] }, this.settings.tooltip(this.zones[i])) : this.tipAt(null);
    };
    /** How far a press may slip and still count as a tap. */
    const slack = (e: PointerEvent) => (e.pointerType === "mouse" ? 4 : 9);
    const drag = (dx: number, dy: number) => {
      const [x, y] = this.world(dx, dy);
      this.aim({ x: this.goal.x - x, y: this.goal.y - y }, true);
    };
    c.addEventListener("pointerdown", (e) => {
      down.set(e.pointerId, point(e)); moved = 0;
      if (e.pointerType === "mouse") c.setPointerCapture(e.pointerId);
    });
    c.addEventListener("pointermove", (e) => {
      const at = point(e), last = down.get(e.pointerId);
      if (!last) return over(this.hit(...at), at);
      const others = [...down].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
      moved += Math.hypot(at[0] - last[0], at[1] - last[1]);
      if (others.length) {
        drag((at[0] - last[0]) / 2, (at[1] - last[1]) / 2);
        this.zoomBy(Math.hypot(at[0] - others[0][0], at[1] - others[0][1]) / Math.max(Math.hypot(last[0] - others[0][0], last[1] - others[0][1]), 1), others[0], true);
      } else if (moved > slack(e)) {
        drag(at[0] - last[0], at[1] - last[1]);
        this.tipAt(null);
      }
      down.set(e.pointerId, at);
    });
    c.addEventListener("pointerup", (e) => {
      if (down.delete(e.pointerId) && moved <= slack(e)) {
        const at = point(e), i = this.hit(...at);
        if (e.pointerType !== "mouse") over(i, at);
        if (i >= 0 && this.zones[i].modelled) this.settings.onSelect?.(this.zones[i]);
      }
    });
    c.addEventListener("pointercancel", (e) => down.delete(e.pointerId));
    c.addEventListener("pointerleave", (e) => { down.delete(e.pointerId); this.hover = -1; this.tipAt(null); this.redraw(); });
    c.addEventListener("wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey) return; // a plain wheel keeps scrolling the page
      e.preventDefault();
      this.zoomBy(Math.exp(-e.deltaY / 240), point(e), true);
    }, { passive: false });
  }
}

function reverse(r: Ring): Ring {
  const out = new Float64Array(r.length);
  for (let i = 0; i < r.length; i += 2) { out[i] = r[r.length - 2 - i]; out[i + 1] = r[r.length - 1 - i]; }
  return out;
}

/** Wire the buttons that sit beside a map. */
export function mapButtons(root: string, host: HTMLElement, city: City): void {
  const press = (name: string, run: () => void) => $(`${root} [data-map=${name}]`).addEventListener("click", run);
  press("in", () => city.zoomBy(1.5));
  press("out", () => city.zoomBy(1 / 1.5));
  press("reset", () => city.reset());
  viewButtons(root, host, (flat) => city.flatten(flat), (by) => city.turnBy(by));
}
