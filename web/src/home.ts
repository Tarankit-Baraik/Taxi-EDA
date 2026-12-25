import { City, mapButtons } from "./city";
import { type Anomalies, type Benchmark, type Eda, type Flows, type Horizon, load, type MapDay, type Year, type Zone } from "./data";
import {
  $, bars, calm, checked, el, facts, hourLabel, longDate, MONTHS, one, onTheme, options, poles, ramp, signed, start, svg, table, tip,
  two, whenNear, whole, zoneOptions,
} from "./ui";
import { drawYear } from "./year";

type Layer = "actual" | "predicted" | "error";
const AMOUNT_BINS = [1, 5, 20, 50, 100, 200], AMOUNT_LABELS = ["0", "1–4", "5–19", "20–49", "50–99", "100–199", "200+"];
const ERROR_BINS = [-30, -10, -3, 3, 10, 30], ERROR_LABELS = ["30+ too few", "10–29", "3–9", "Within 3", "3–9", "10–29", "30+ too many"];
const bin = (v: number, bins: number[]) => bins.filter((b) => v >= b).length;
const BOROUGHS = ["Manhattan", "Queens", "Brooklyn", "Bronx"];

const state = { date: "2025-11-19", hour: 18, zone: 161 }; // Midtown Center, an ordinary Wednesday evening

void start("#hero", async () => {
  const [zones, shapes, eda, year, flows] = await Promise.all([
    load<Zone[]>("zones.json"), load<object>("zones.geojson"), load<Eda>("eda.json"), load<Year>("year.json"), load<Flows>("flows.json"),
  ]);

  const dateInput = $<HTMLInputElement>("#date"), hourInput = $<HTMLInputElement>("#hour"), zoneInput = $<HTMLSelectElement>("#zone");
  options(zoneInput, zoneOptions(zones), String(state.zone));

  let day: MapDay, horizon: Horizon = "h1";
  const forecast = (zone: number, h = state.hour, ahead = horizon) => {
    const tenths = day[ahead]?.[h][zone - 1] ?? null;
    return tenths === null ? null : tenths / 10;
  };
  const value = (zone: number, layer: Layer): number | null => {
    const actual = day.actual[state.hour][zone - 1];
    if (layer === "actual") return actual;
    const p = forecast(zone);
    return p === null || layer === "predicted" ? p : p - actual;
  };

  const hero = $("#hero");
  const city = new City($("#city"), zones, shapes, {
    insets() {
      if (innerWidth < 1100) return { left: 0, right: 0, top: 20, bottom: 10 };
      const box = hero.getBoundingClientRect(), fade = 40; // the soft edge of a side panel
      return {
        left: $(".panel.side").getBoundingClientRect().right - box.left + fade, right: box.right - $(".panel.zone").getBoundingClientRect().left + fade,
        top: 70, bottom: box.bottom - $("#dock").getBoundingClientRect().top,
      };
    },
    tooltip(zone) {
      const p = forecast(zone.id), actual = day.actual[state.hour][zone.id - 1];
      return tip(`${zone.name}, ${zone.borough}`, [
        { value: whole.format(actual), label: "pickups" },
        ...(p === null ? [] : [
          { value: whole.format(p), label: "forecast" }, { value: signed(p - actual, whole.format), label: "error" },
        ]),
      ]);
    },
    onSelect: (zone) => pickZone(zone.id),
  });
  mapButtons("#tools", hero, city);

  function paintMap(still?: boolean): void {
    const layer = checked("layer") as Layer, isError = layer === "error";
    const colors = isError ? poles() : ramp(), bins = isError ? ERROR_BINS : AMOUNT_BINS;
    const chosen = value(state.zone, layer);
    city.selected = state.zone - 1;
    city.pinText = chosen === null ? "" : `${zones[state.zone - 1].name} ${isError ? signed(chosen, whole.format) : whole.format(chosen)}`;
    city.show(zones.map((z) => {
      const v = value(z.id, layer) ?? 0;
      return { color: colors[bin(v, bins)], height: Math.min(Math.sqrt(Math.abs(v) / (isError ? 250 : 900)), 1.1) };
    }), still);
    $("#legend").replaceChildren(...(isError ? ERROR_LABELS : AMOUNT_LABELS).map((label, i) =>
      el("li", {}, el("i", { style: `background:var(--${isError ? "div" : "seq"}-${i})` }), label)));
  }

  /** A line of a list that takes the reader to its zone. */
  function entry(id: number, text: string, ...before: Node[]): HTMLElement {
    const b = el("button", { type: "button" }, ...before, el("span", {}, zones[id - 1].name.replaceAll("/", "/\u200b")), el("b", {}, text)); // a long name may break after the slash
    if (id === state.zone) b.setAttribute("aria-current", "true");
    b.addEventListener("click", () => pickZone(id));
    return el("li", {}, b);
  }
  /** Room for the two lists in pixels, kept because measuring makes the browser lay out the page again. */
  const room = { now: 90, zone: 150 };

  /** The cabs leave on one broad road that splits up: the wider the lane, the more trips. */
  function paintRoads(): void {
    // A quiet zone has too few trips to trace, so its road leads to the closest zones with 50 pickups an hour or more.
    const list = $("#zone-top"), sent = flows.from_zone[state.zone];
    const lanes = sent ?? city.nearest(state.zone - 1).filter((i) => zones[i].mean >= 50).slice(0, 10).map((i): [number, number] => [i + 1, zones[i].mean]);
    const routes = lanes.slice(0, Math.max(3, Math.floor(room.zone / 30)));
    $("#zone-roads").textContent = sent ? "Where riders go from here, trips a day" : "Too few riders to trace. Nearest busy zones, pickups an hour";
    const tall = Math.min(room.zone / routes.length, 46), all = routes.reduce((a, [, n]) => a + n, 0), trunk = tall * routes.length * 0.5;
    let top = (tall * routes.length - trunk) / 2;
    list.style.cssText = `--tall:${tall}px;--trunk:${trunk}px;--top:${top}px`;
    list.replaceChildren(...routes.map(([id, n], i) => {
      const wide = (trunk * n) / all, from = top + wide / 2 - i * tall, d = `M4 ${from}C38 ${from} 34 ${tall / 2} 70 ${tall / 2}`;
      top += wide;
      return entry(id, n < 10 ? one(n) : whole.format(n), svg("svg", { "aria-hidden": "true" },
        svg("path", { d, "stroke-width": Math.max(wide - 1, 1) }), ...(wide > 7 ? [svg("path", { d, class: "lane" })] : [])));
    }));
  }

  function paintCity(): void {
    const h = state.hour, actual = day.actual[h], total = actual.reduce((a, b) => a + b, 0);
    const date = new Date(`${day.date}T00:00`), name = date.toLocaleDateString("en-US", { weekday: "long" });
    const usual = eda.hour_by_weekday[(date.getDay() + 6) % 7][h], gap = Math.round((100 * (total - usual)) / usual);
    const when = `${longDate(day.date)}, ${hourLabel(h)}`, holiday = year.holidays[day.date];
    $("#now-when").textContent = `${when}${holiday ? ` (${holiday})` : ""}`;
    $("#now-total").textContent = whole.format(total);

    const known = zones.filter((z) => forecast(z.id) !== null);
    const expected = known.reduce((a, z) => a + forecast(z.id)!, 0), missed = known.reduce((a, z) => a + Math.abs(value(z.id, "error")!), 0);
    const versus = gap === 0 ? `A typical ${name} hour.` : `${Math.abs(gap)}% ${gap > 0 ? "busier" : "quieter"} than a typical ${name} at this hour.`;
    const outlook = known.length
      ? ` The forecast said ${whole.format(expected)}. Added up zone by zone, it was off by ${whole.format(missed)} trips.`
      : day.h1 ? " The clocks changed here, so no forecast is scored." : " The model was still learning. Its forecasts begin in April.";
    $("#now-usual").textContent = versus + outlook;
    $("#readout").textContent = `${when}: ${whole.format(total)} pickups. ${versus}`;

    const parts = BOROUGHS.map((b) => zones.reduce((a, z) => a + (z.borough === b ? actual[z.id - 1] : 0), 0));
    $("#now-split").replaceChildren(...parts.map((n, i) => el("i", { class: `b-${i}`, style: `flex-grow:${n}` })));
    $("#now-key").replaceChildren(...parts.map((n, i) =>
      el("li", {}, el("i", { class: `b-${i}` }), BOROUGHS[i], el("b", {}, total ? `${one((100 * n) / total)}%` : "–"))));

    const busiest = zones.map((z) => ({ id: z.id, n: actual[z.id - 1] })).sort((a, b) => b.n - a.n);
    $("#now-top").replaceChildren(...busiest.slice(0, Math.max(3, Math.floor(room.now / 30))).map(({ id, n }) => {
      const line = entry(id, whole.format(n));
      line.style.setProperty("--share", String(n / Math.max(busiest[0].n, 1)));
      return line;
    }));
  }

  function paintZone(): void {
    const zone = zones[state.zone - 1], hours = day.actual.map((r) => r[state.zone - 1]);
    const forecasts = hours.map((_, h) => forecast(zone.id, h)), most = Math.max(...hours, ...forecasts.map((f) => f ?? 0), 1);
    const inner = 48, outer = 112, r = (v: number) => inner + (outer - inner) * (v / most), step = (2 * Math.PI) / 24;
    const at = (radius: number, a: number) => `${(radius * Math.sin(a)).toFixed(1)} ${(-radius * Math.cos(a)).toFixed(1)}`;
    const wedge = (h: number, a: number, b: number) => {
      const p = h * step + 0.022, q = (h + 1) * step - 0.022;
      return `M${at(a, p)}L${at(b, p)}A${b} ${b} 0 0 1 ${at(b, q)}L${at(a, q)}A${a} ${a} 0 0 0 ${at(a, p)}Z`;
    };
    const now = hours[state.hour], dial = svg("svg", { viewBox: "-150 -134 300 268", "aria-hidden": "true" },
      svg("circle", { r: outer, class: "ring" }), svg("circle", { r: (inner + outer) / 2, class: "ring" }));
    hours.forEach((v, h) => {
      const g = svg("g", { class: h === state.hour ? "on" : "" }, svg("path", { class: "hit", d: wedge(h, inner - 6, outer + 6) }));
      if (v) g.append(svg("path", { class: "bar", d: wedge(h, inner, Math.max(r(v), inner + 1.5)) }));
      const f = forecasts[h];
      if (f !== null) g.append(svg("path", { class: "aim", d: `M${at(r(f), h * step + 0.02)}A${r(f)} ${r(f)} 0 0 1 ${at(r(f), (h + 1) * step - 0.02)}` }));
      g.append(svg("title", {}, `${hourLabel(h)}: ${whole.format(v)} pickups`));
      g.addEventListener("click", () => pickHour(h));
      dial.append(g);
    });
    for (const [h, label] of [[0, "12 am"], [6, "6 am"], [12, "noon"], [18, "6 pm"]] as const) {
      const a = h * step;
      dial.append(svg("text", { x: (outer + 20) * Math.sin(a), y: -(outer + 14) * Math.cos(a) + 4, "text-anchor": "middle", class: h % 12 ? "side" : "" }, label));
    }
    dial.append(svg("text", { class: "big", y: 6, "text-anchor": "middle" }, whole.format(now)), svg("text", { y: 24, "text-anchor": "middle" }, "pickups"));
    $("#dial").replaceChildren(dial);

    $("#zone-text").textContent = day.h1 ? "One day as a clock, the forecast in blue." : "One day as a clock, midnight at the top.";
    const rank = 1 + day.actual[state.hour].filter((n) => n > now).length, net = flows.balance["All day"][zone.id - 1];
    const pairs: [string, string][] = [
      ["Rank now", now ? `${rank} of 263` : "–"], ["Average hour", one(zone.mean)], [net < 0 ? "Cabs short" : "Cabs to spare", `${whole.format(Math.abs(net))} a day`],
    ];
    const soon = forecast(zone.id, state.hour, "h1"), before = forecast(zone.id, state.hour, "h24");
    if (soon !== null) {
      const scored = hours.flatMap((n, h) => (forecasts[h] === null ? [] : [{ n, miss: Math.abs(forecasts[h]! - n) }])), trips = scored.reduce((a, x) => a + x.n, 0);
      pairs.unshift(["1 h forecast", whole.format(soon)], ["24 h forecast", before === null ? "–" : whole.format(before)],
        ["Day’s miss", trips ? `${whole.format((100 * scored.reduce((a, x) => a + x.miss, 0)) / trips)}%` : "–"]);
    }
    $("#zone-pairs").replaceChildren(...pairs.map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v))));
    paintRoads();
    $<HTMLAnchorElement>("#zone-more").href = `/forecast/?zone=${zone.id}`;
  }

  function paintCurve(): void {
    const box = $<SVGElement>("#curve"), w = box.clientWidth, h = box.clientHeight, totals = day.actual.map((r) => r.reduce((a, b) => a + b, 0));
    const known = day[horizon]?.map((r) => (r.every((v) => v === null) ? null : r.reduce<number>((a, b) => a + (b ?? 0) / 10, 0)));
    const most = Math.max(...totals, 6000), pad = 11; // half a slider thumb, so the marks line up with it
    const x = (i: number) => pad + (i * (w - 2 * pad)) / 23, y = (v: number) => h - 20 - (v / most) * (h - 28);
    const line = (values: (number | null)[]) => values.map((v, i) => (v === null ? "" : `${i && values[i - 1] !== null ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`)).join("");
    box.setAttribute("viewBox", `0 0 ${w} ${h}`);
    box.replaceChildren(
      svg("defs", {}, svg("linearGradient", { id: "fill", x1: 0, y1: 0, x2: 0, y2: 1 }, svg("stop", { offset: 0, class: "from" }), svg("stop", { offset: 1, class: "to" }))),
      svg("path", { class: "area", d: `${line(totals)}L${x(23)} ${h - 20}L${x(0)} ${h - 20}Z` }),
      svg("path", { class: "line", d: line(totals) }),
      ...(known ? [svg("path", { class: "aim", d: line(known) })] : []),
      svg("line", { class: "cursor", x1: x(state.hour), x2: x(state.hour), y1: 0, y2: h - 20 }),
      svg("circle", { class: "dot", cx: x(state.hour), cy: y(totals[state.hour]), r: 5 }),
      ...[0, 6, 12, 18, 23].map((i) => svg("text", { x: x(i), y: h - 4, "text-anchor": i === 0 ? "start" : i === 23 ? "end" : "middle" }, i === 12 ? "noon" : hourLabel(i))),
    );
  }

  function paint(): void {
    horizon = checked("horizon") as Horizon;
    // January to March trained the first model, so no honest forecast exists for those dates.
    for (const input of document.querySelectorAll<HTMLInputElement>('input[name="layer"]')) input.disabled = input.value !== "actual" && !day.h1;
    $<HTMLFieldSetElement>("#ahead").disabled = !day.h1;
    if (!day.h1) $<HTMLInputElement>('input[name="layer"][value="actual"]').checked = true;
    hourInput.value = String(state.hour); dateInput.value = state.date; zoneInput.value = String(state.zone);
    hourInput.setAttribute("aria-valuetext", hourLabel(state.hour));
    paintMap(); paintCity(); paintZone(); paintCurve();
  }

  let turn = 0;
  async function go(date: string, hour?: number): Promise<void> {
    const mine = ++turn;
    hero.setAttribute("aria-busy", "true");
    try {
      const next = await load<MapDay>(`map/${date}.json`);
      if (mine !== turn) return; // a newer choice is on its way
      day = next; state.date = date;
      state.hour = hour ?? state.hour; // the reader may have moved the hour while the day was loading
      paint();
    } catch (error) {
      if (!day) throw error;
      if (mine === turn) $("#now-usual").textContent = `That day could not load: ${(error as Error).message}. Check your connection and choose it again.`;
    } finally {
      if (mine === turn) hero.removeAttribute("aria-busy");
    }
  }
  function pickHour(h: number): void { state.hour = h; paint(); }
  function pickZone(id: number): void { state.zone = id; paint(); city.focus(id - 1); }

  await go(state.date);

  const step = (days: number) => {
    const d = new Date(`${state.date}T12:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    if (d.getUTCFullYear() === 2025) void go(d.toISOString().slice(0, 10));
  };
  $("#day-back").addEventListener("click", () => step(-1));
  $("#day-next").addEventListener("click", () => step(1));
  dateInput.addEventListener("change", () => dateInput.validity.valid && void go(dateInput.value));
  hourInput.addEventListener("input", () => { stop(); pickHour(Number(hourInput.value)); });
  zoneInput.addEventListener("change", () => pickZone(Number(zoneInput.value)));
  $("#dock").addEventListener("change", (e) => { if ((e.target as HTMLInputElement).type === "radio") paint(); });
  $("#dock").addEventListener("submit", (e) => e.preventDefault());

  const play = $("#play");
  let playing = 0;
  function stop(): void {
    clearInterval(playing); playing = 0;
    play.setAttribute("aria-label", "Play the day"); play.classList.remove("on");
  }
  play.addEventListener("click", () => {
    if (playing) return stop();
    if (state.hour === 23) pickHour(0);
    play.setAttribute("aria-label", "Pause"); play.classList.add("on");
    playing = window.setInterval(() => (state.hour === 23 || document.hidden ? stop() : pickHour(state.hour + 1)), 650);
  });
  onTheme(hero, () => paintMap(true));
  new ResizeObserver(paintCurve).observe($("#curve"));
  new ResizeObserver(([e]) => { room.now = e.contentRect.height; paintCity(); }).observe($("#now-top"));
  new ResizeObserver(([e]) => { room.zone = e.contentRect.height; paintRoads(); }).observe($("#zone-top"));

  const jump = async (date: string, hour: number, zone = state.zone) => {
    stop();
    state.zone = zone;
    hero.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
    await go(date, hour);
    city.focus(zone - 1);
  };
  $("#moment-list").replaceChildren(...year.moments.map((m) => {
    const [date, hour] = m.time.split("T"), most = Math.max(m.pickups, m.usual);
    const bar = (n: number, kind: string, label: string) =>
      el("span", { class: `measure ${kind}`, style: `--share:${n / most}` }, el("i"), el("em", {}, el("b", {}, whole.format(n)), ` ${label}`));
    const button = el("button", { type: "button" },
      el("strong", {}, m.title), el("span", {}, m.context), bar(m.pickups, "was", "pickups"), bar(m.usual, "usual", "usual"),
      el("small", {}, `${zones[m.zone - 1].name}, ${new Date(`${date}T00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })} at ${hourLabel(Number(hour))}. ` +
        `The whole city: ${whole.format(m.city)}, usually ${whole.format(m.city_usual)}.`));
    button.addEventListener("click", () => void jump(date, Number(hour), m.zone));
    return el("li", {}, button);
  }));

  whenNear("#year", async () => {
    const days = year.pickups, best = days.indexOf(Math.max(...days)), least = days.indexOf(Math.min(...days));
    const dateOf = (i: number) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
    drawYear($("#year-stage"), "#year-tools", "#year-legend", year, (date) => void jump(date, state.hour));
    facts("#year-facts", [
      [`${one(eda.total_pickups / 1e6)} million`, "pickups in 2025"],
      [whole.format(days[best]), `on the busiest day, ${longDate(dateOf(best))}`],
      [whole.format(days[least]), `on the quietest, ${year.holidays[dateOf(least)] ?? longDate(dateOf(least))}`],
    ]);
    table($("#year-table"), "Average pickups per day", ["Month", "Pickups per day"], eda.monthly.pickups_per_day.map((n, i) => [MONTHS[i], whole.format(n)]));
  });
});

whenNear("#question", async () => {
  const { horizons: h } = await load<Benchmark>("benchmark.json"), row = (label: string, value: number, dark = false) => ({ label, value, text: `${one(value)}%`, dark });
  $("#question-bars").append(bars("Trips missed in November and December", [
    row("The same hour last week", h.naive.wape, true), row("The model, a day ahead", h.h24.wape), row("The model, an hour ahead", h.h1.wape)]));
});

whenNear("#holiday", async () => {
  const b = await load<Benchmark>("benchmark.json"), day = b.segments.find((s) => s.name === "Thanksgiving")!;
  $("#holiday-text").textContent =
    `Midtown emptied, and last week's numbers were useless: across the city they missed by ${whole.format(day.naive.wape)}% of all trips. ` +
    `The model had never met a Thanksgiving either. Looking one hour ahead, it noticed the silence and missed ${whole.format(day.h1.wape)}%.`;
  const { weekChart } = await import("./week");
  await weekChart("#holiday-chart", 161, "2025-11-24", "2025-11-30");
});

whenNear("#twist", async () => {
  const [b, a] = await Promise.all([load<Benchmark>("benchmark.json"), load<Anomalies>("anomalies.json")]);
  const flagged = (100 * (a.total_records - a.by_reason[0])) / a.total_records, m = a.fare_check.models;
  $("#twist-text").textContent =
    `${one(flagged)}% of the records look broken, so the first instinct is to delete them. But most were real riders in a cab with a faulty meter. Delete the record and the rider vanishes too. ` +
    "Prices tell the opposite story: there, only clean trips teach anything.";
  $("#twist-bars").replaceChildren(
    bars("Typical miss of the demand forecast, in trips (RMSE)", [
      { label: "All flagged records removed", value: b.arms.strict.rmse, text: one(b.arms.strict.rmse), dark: true },
      { label: "Raw records", value: b.arms.raw.rmse, text: one(b.arms.raw.rmse) },
      { label: "Only non-trips removed", value: b.arms.count_aware.rmse, text: one(b.arms.count_aware.rmse) }]),
    bars("Average miss of a fare model", [
      { label: "Fitted on raw records", value: m.raw.mae, text: `$${two(m.raw.mae)}`, dark: true },
      { label: "Fitted on clean trips", value: m.filtered.mae, text: `$${two(m.filtered.mae)}` }]),
  );
});
