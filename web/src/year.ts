// 365 days, either as towers that can be turned or as a flat calendar. Tower height is linear from zero, so heights compare fairly.

import { shade } from "./city";
import type { Year } from "./data";
import { $, calm, el, floatingTip, longDate, MONTHS, onTheme, ramp, tip, token, viewButtons, whole } from "./ui";

const BINS = [80_000, 100_000, 120_000, 140_000, 160_000], LABELS = ["Under 80K", "80K", "100K", "120K", "140K", "160K+"];
const NAMED: Record<string, string> = { "2025-07-04": "July 4", "2025-11-27": "Thanksgiving", "2025-12-25": "Christmas" };
const HOME = { turn: 20, flat: 0 }; // degrees, and 0 for towers or 1 for the calendar
const GAP = 0.6; // columns between two months of the calendar
type Point = [number, number];
const CORNERS: Point[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

export function drawYear(host: HTMLElement, buttons: string, legend: string, year: Year, choose: (date: string) => void): void {
  const canvas = el("canvas", { role: "img", "aria-label": "Pickups on each day of 2025. The table below lists the months." }) as HTMLCanvasElement;
  const pen = canvas.getContext("2d")!, tipAt = floatingTip(host), most = Math.max(...year.pickups);
  host.prepend(canvas);
  $(legend).append(...LABELS.map((label, i) => el("li", {}, el("i", { style: `background:var(--seq-${i + 1})` }), label)));

  const first = (new Date("2025-01-01T00:00Z").getUTCDay() + 6) % 7;
  let next = 0;
  const days = year.pickups.map((n, i) => {
    const day = new Date(Date.UTC(2025, 0, 1 + i)), month = day.getUTCMonth(), weekday = (i + first) % 7;
    // A calendar column is one week of one month, so a new month always opens a new column.
    if (day.getUTCDate() === 1 || weekday === 0) next++;
    return {
      n, month, weekday, date: day.toISOString().slice(0, 10), week: Math.floor((i + first) / 7), column: next - 1 + month * GAP,
      tone: 1 + BINS.filter((b) => n >= b).length, shape: new Path2D(),
    };
  });
  const view = { ...HOME }, goal = { ...HOME };
  let hover = -1, began = Infinity, frame = 0, last = 0;

  function draw(now: number): void {
    const glide = calm ? 1 : 1 - Math.exp(-Math.min(now - last, 50) / 110);
    let moving = false;
    for (const k of ["turn", "flat"] as const) {
      const gap = goal[k] - view[k];
      if (Math.abs(gap) < 0.002) view[k] = goal[k];
      else { view[k] += gap * glide; moving = true; }
    }
    last = now;

    // Phones get the year in two halves, so each day stays big enough to touch.
    const w = host.clientWidth, halves = w < 760 ? 2 : 1, mix = (a: number, b: number) => a + (b - a) * view.flat;
    const parts = halves === 1 ? [days] : [days.slice(0, 181), days.slice(181)];
    const angle = (view.turn * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    const most3d = w * (halves === 2 ? 0.13 : 0.064), ground = w * (halves === 2 ? 0.34 : 0.28), room = halves === 2 ? 12 : 56;
    const columns = Math.max(...parts.map((p) => p.at(-1)!.column - p[0].column + 1)), cell = Math.min((w - 40) / columns, 26);
    const block = mix(room + most3d + ground + 30, 7 * cell + 36), h = Math.round(block * halves), dpr = Math.min(devicePixelRatio, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); canvas.style.height = `${h}px`;
    }
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    pen.clearRect(0, 0, w, h);
    const colors = ramp(), ink = token("ink"), soft = token("soft"), run = calm ? 1 : Math.min(Math.max(now - began, 0) / 1100, 1);
    const face = (d: (typeof days)[number], color: string, ...p: Point[]) => {
      const side = new Path2D();
      p.forEach(([x, y], i) => (i ? side.lineTo(x, y) : side.moveTo(x, y)));
      side.closePath();
      pen.fillStyle = color; pen.fill(side); d.shape.addPath(side);
    };
    pen.font = "13px 'Archivo Variable', sans-serif";

    parts.forEach((part, half) => {
      const weeks = part.at(-1)!.week - part[0].week + 1, top = half * block;
      const unit = Math.min((w - 24) / (weeks * cos + 7 * Math.abs(sin)), ground / ((weeks * Math.abs(sin) + 7 * cos) * 0.6)), tall = unit * 3.4;
      /** A point of the week-by-weekday plane, between the turned ground and the flat calendar. */
      const spot = (d: (typeof days)[number], dx: number, dy: number): Point => {
        const gx = d.week - part[0].week - (weeks - 1) / 2 + dx, gy = d.weekday - 3 + dy;
        return [
          mix(w / 2 + unit * (cos * gx - sin * gy), 36 + (d.column - part[0].column + 0.5 + dx) * cell),
          top + mix(room + most3d + ground / 2 + unit * 0.6 * (sin * gx + cos * gy), 26 + (d.weekday + 0.5 + dy) * cell),
        ];
      };
      const labels: (() => void)[] = [];
      for (const d of [...part].sort((a, b) => sin * (a.week - b.week) + cos * (a.weekday - b.weekday))) {
        const grow = 1 - (1 - Math.min(Math.max(run * 1.6 - (d.week / 53) * 0.6, 0), 1)) ** 3, up = (d.n / most) * tall * grow * (1 - view.flat);
        const base = CORNERS.map(([x, y]) => spot(d, x * 0.43, y * 0.43)), roof = base.map(([x, y]): Point => [x, y - up]);
        const color = days[hover] === d ? ink : colors[d.tone], dark = (by: number) => (days[hover] === d ? ink : shade(color, by));
        d.shape = new Path2D();
        if (view.flat === 1) {
          d.shape.roundRect(...base[0], base[2][0] - base[0][0], base[2][1] - base[0][1], cell * 0.2);
          pen.fillStyle = color; pen.fill(d.shape);
        } else {
          face(d, dark(0.4), base[3], base[2], roof[2], roof[3]);
          if (sin > 0) face(d, dark(0.17), base[1], base[2], roof[2], roof[1]);
          if (sin < 0) face(d, dark(0.55), base[0], base[3], roof[3], roof[0]);
          face(d, color, ...roof);
        }
        if (NAMED[d.date] && halves === 1 && run === 1 && view.flat < 1) {
          labels.push(() => {
            // The label stands clear of every roof beside it.
            const [x, y] = spot(d, 0, 0);
            const high = Math.min(...part.map((o) => { const [ox, oy] = spot(o, 0, 0); return Math.abs(ox - x) < 48 ? oy - (o.n / most) * tall : y; })) - 14;
            pen.globalAlpha = 1 - view.flat;
            pen.strokeStyle = soft; pen.lineWidth = 1;
            pen.beginPath(); pen.moveTo(x, y - up); pen.lineTo(x, high); pen.stroke();
            pen.fillStyle = ink; pen.textAlign = x > w - 60 ? "right" : "center";
            pen.fillText(NAMED[d.date], x, high - 7);
            pen.globalAlpha = 1;
          });
        }
        if (d.date.endsWith("-01")) {
          labels.push(() => {
            // Months are named along the front edge of the ground, or on top of the calendar.
            const [x, y] = spot({ ...d, weekday: mix(6, 0) }, 0, mix(0.5, -0.5));
            pen.fillStyle = soft; pen.textAlign = sin > 0.4 && view.flat < 0.5 ? "right" : "left";
            pen.fillText(MONTHS[d.month], x - mix(0, cell * 0.43), y + mix(18, -8));
          });
        }
      }
      labels.forEach((label) => label());
      pen.globalAlpha = view.flat; pen.fillStyle = soft; pen.textAlign = "left";
      if (cell > 9) [["Mon", 0], ["Wed", 2], ["Fri", 4], ["Sun", 6]].forEach(([name, d]) => pen.fillText(name as string, 0, top + 26 + (Number(d) + 0.5) * cell + 4));
      pen.globalAlpha = 1;
    });
    if (run < 1 && began < Infinity || moving) redraw();
  }
  const redraw = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  };

  const find = (e: PointerEvent | MouseEvent) => {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    const front = (i: number) => days[i].week * Math.sin((view.turn * Math.PI) / 180) + days[i].weekday * Math.cos((view.turn * Math.PI) / 180);
    const under = days.flatMap((d, i) => (pen.isPointInPath(d.shape, x, y) ? [i] : []));
    return { x, y, i: under.reduce((a, b) => (a < 0 || front(b) > front(a) ? b : a), -1) };
  };
  canvas.addEventListener("pointermove", (e) => {
    const { x, y, i } = find(e);
    if (i !== hover) { hover = i; redraw(); }
    canvas.style.cursor = i < 0 ? "" : "pointer";
    if (i < 0) return tipAt(null);
    const d = days[i], holiday = year.holidays[d.date];
    tipAt({ x, y }, tip(longDate(d.date), [{ value: whole.format(d.n), label: "pickups" }, ...(holiday ? [{ value: holiday, label: "" }] : [])]));
  });
  canvas.addEventListener("pointerleave", () => { hover = -1; tipAt(null); redraw(); });
  canvas.addEventListener("click", (e) => { const { i } = find(e); if (i >= 0) choose(days[i].date); });
  const aim = (change: Partial<typeof HOME>) => { Object.assign(goal, change); redraw(); };
  viewButtons(buttons, host, (flat) => aim({ flat: Number(flat) }), (by) => aim({ turn: Math.min(Math.max(goal.turn + 15 * by, -50), 50) }));
  $(`${buttons} [data-map=reset]`).addEventListener("click", () => aim({ turn: HOME.turn }));
  onTheme(host, redraw);
  new ResizeObserver(redraw).observe(host);
  // The skyline rises once, when the reader arrives.
  const seen = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    seen.disconnect(); began = performance.now(); redraw();
  }, { threshold: 0.3 });
  seen.observe(host);
}
