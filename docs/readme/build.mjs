// Rebuilds every image the README uses, so its pictures and numbers stay tied to the project's own data.
//   cd web && npm run build && npm run preview     serve the dashboard on :4173 first (or set SITE)
//   node docs/readme/build.mjs                     needs Chrome, ffmpeg and web/node_modules
//   node docs/readme/build.mjs results             one part only: banner | promo | button | results | shots | preview | strips | icons
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = fileURLToPath(new URL(".", import.meta.url)), WEB = join(OUT, "../../web");
const { chromium } = createRequire(join(WEB, "package.json"))("@playwright/test");
const SITE = process.env.SITE ?? "http://localhost:4173", TMP = mkdtempSync(join(tmpdir(), "taxi-readme-"));
const json = (name) => JSON.parse(readFileSync(join(WEB, `public/data/${name}.json`), "utf8"));
const ffmpeg = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a], { stdio: "inherit" });
const webp = (png, name, quality = 88) => ffmpeg("-i", png, "-c:v", "libwebp", "-quality", String(quality), join(OUT, `${name}.webp`));

const browser = await chromium.launch({ channel: "chrome" });
/** A page of the site in dark mode, with extra CSS on top. */
async function open(path, width, height, css = "", options = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: "dark", reducedMotion: "reduce", ...options });
  await page.goto(SITE + path, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: `.daynight { display: none !important } ${css}` });
  return page;
}
/** Screenshot with see-through round corners, so the image sits on GitHub's light and dark pages alike. */
async function card(page, name, quality) {
  await page.addStyleTag({ content: `html, body { background: none !important } body { overflow: hidden !important; height: 100vh; clip-path: inset(0 round 18px) }
    body::before { content: ""; position: fixed; inset: 0; z-index: -1; background: #000 } /* a colour on the body itself would fill the corners too */
    body::after { content: ""; position: fixed; inset: 0; z-index: 99; border-radius: 18px; box-shadow: inset 0 0 0 1px #29292c; pointer-events: none }` });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(TMP, `${name}.png`), omitBackground: true });
  await page.close();
  webp(join(TMP, `${name}.png`), name, quality);
}
/** Replace the page with our own markup. The site's font and colours stay. */
const draw = (page, html) => page.evaluate((h) => { document.body.className = ""; document.body.innerHTML = h; return document.fonts.ready.then(() => {}); }, html);
async function goTo(page, date, hour) {
  await page.fill("#date", date);
  await page.dispatchEvent("#date", "change");
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.activeElement.blur());
  await setHour(page, hour);
  await page.waitForTimeout(700);
}
const setHour = (page, hour) => page.$eval("#hour", (e, h) => { e.value = h; e.dispatchEvent(new Event("input", { bubbles: true })); }, hour);

const parts = {
  // The dashboard's own map at the busiest hour of the year, with the headline where the side panel was.
  async banner() {
    const page = await open("/", 1280, 560, `
      .hero { height: 560px !important; min-height: 0 !important } .hero::after, .hero .panel::before, .now::before { content: none !important }
      .bar, .tools, .pin, .hero ~ *, footer { display: none !important }
      .panel { position: absolute !important; grid-area: 1 / 1 / -1 / -1 !important } .panel.zone, .dock { opacity: 0 }
      .panel.side { left: 0; top: 0; width: 440px; height: 560px; padding: 0 !important }
      .panel.zone { left: 1530px; width: 10px } .dock { left: 0; top: 640px; height: 10px } /* the map's camera fits between these */
      .copy { position: absolute; left: 56px; top: 50px; width: 470px } .copy img { display: block; width: 116px }
      .copy h1 { margin-top: 34px; font-size: 55px; line-height: 1.03 } .copy p { position: absolute; top: 414px; width: 330px; color: #a9abb0; font-size: 15px; line-height: 1.5 }`);
    await goTo(page, "2025-05-08", 18);
    await page.evaluate(() => { document.querySelector(".panel.side").innerHTML = `<div class="copy"><img src="/art/logo.svg" alt="">
      <h1>Where will New&nbsp;York need a&nbsp;taxi next?</h1><p>Each block is a taxi zone. The taller it stands, the more pickups. This is the busiest hour of 2025: Thursday, May&nbsp;8, 6&nbsp;pm.</p></div>`; });
    await card(page, "banner", 90);
  },

  // Holds the place of the promo video until there is one.
  async promo() {
    const page = await open("/patterns/", 1280, 540, `
      .bar, .study, footer, .chapter ~ * { display: none !important }
      .chapter { height: 540px; padding: 58px 56px 0 !important; margin: 0; --orb-right: 15%; --orb-bottom: 50% }
      .chapter h1 { max-width: none; font-size: 58px } .chapter p { margin-top: 14px; font-size: 20px }
      .chapter .skyline { position: absolute; left: 0; bottom: 0; width: 100%; height: 300px; margin: 0 }`);
    await page.evaluate(() => {
      document.querySelector(".chapter h1").innerHTML = "The promo video<br>stops here soon";
      document.querySelector(".chapter p").textContent = "Until then, take the live dashboard for a ride.";
    });
    await card(page, "promo", 90);
  },

  // A link that looks like the light on a cab's roof.
  async button() {
    const page = await open("/method/", 372, 76);
    await draw(page, `<style>html, body { background: none !important; margin: 0; overflow: hidden }
      a { display: grid; place-items: center; width: 372px; height: 76px; border-radius: 18px; background: #ffdf00; box-shadow: inset 0 0 0 4px #ffdf00, inset 0 0 0 6.5px #000;
        color: #000; font-size: 23px; font-weight: 780; font-stretch: 112%; letter-spacing: -.01em; text-decoration: none }</style><a>Open the live dashboard</a>`);
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(TMP, "button.png"), omitBackground: true });
    await page.close();
    webp(join(TMP, "button.png"), "button", 95);
  },

  // Forecast and cleaning results. Every number is read from the committed result files.
  async results() {
    const { arms, horizons } = json("benchmark"), { rivals, luck } = json("diagnostics"), fares = json("anomalies").fare_check.models;
    const rival = (name) => { const r = rivals.find((x) => x.name === name); if (!r) throw new Error(`no rival "${name}"`); return r.wape; };
    const pct = (v) => `${v.toFixed(1)}%`, trips = (v) => v.toFixed(2), usd = (v) => `$${(Math.round(v * 100) / 100).toFixed(2)}`;
    const bar = (v, max, text, who, kind = "") => `<div class="b"><i class="${kind}" style="width:${(v / max) * 300}px"></i><b>${text}</b><span>${who}</span></div>`;
    const row = (title, sub, ...bars) => `<div class="r"><div><h3>${title}</h3><small>${sub}</small></div><div>${bars.join("")}</div></div>`;
    const miss = (v, who, kind) => bar(v, 46, pct(v), who, kind);
    const page = await open("/method/", 1280, 470);
    await draw(page, `<style>
      body { display: grid; grid-template-columns: 1fr 1fr; gap: 56px; padding: 46px 52px 0; line-height: 1.4 }
      h2 { font-size: 27px } h2 + p { color: var(--soft); margin: 8px 0 30px }
      .r { display: grid; grid-template-columns: 172px 1fr; gap: 20px; margin-bottom: 34px; align-items: center }
      h3 { font-size: 17px; line-height: 1.25 } small { display: block; margin-top: 4px; font-size: 14.5px; line-height: 1.35; color: var(--soft) }
      .b { display: flex; align-items: center; gap: 10px; height: 30px; white-space: nowrap; font-size: 15px }
      .b i { height: 18px; background: #5f626a; border-radius: 0 4px 4px 0; flex: none } .b i.m { background: var(--accent-fill) } .b i.floor { background: none; box-shadow: inset 0 0 0 1.5px #92979f }
      .b b { font-weight: 700; font-variant-numeric: tabular-nums } .b span { color: var(--soft) }
      .key { position: absolute; left: 52px; bottom: 34px; display: flex; gap: 26px; font-size: 15px; color: var(--soft) } .key i { display: inline-block; width: 14px; height: 14px; border-radius: 3px; margin-right: 9px; vertical-align: -2px }</style>
      <section><h2>Trips the forecast misses</h2><p>Lower is better, November and December 2025</p>
      ${row("One hour ahead", "Half the error of repeating last week", miss(horizons.h1.wape, "this model", "m"), miss(rival("Four weeks, scaled to the last hour"), "best simple rival"),
        miss(horizons.naive.wape, "same hour last week"), miss(luck.all, "a perfect forecast", "floor"))}
      ${row("One day ahead", "A third less error", miss(horizons.h24.wape, "this model", "m"), miss(rival("Average of four weeks"), "four-week average"), miss(horizons.naive.wape, "same hour last week"))}
      </section><section><h2>What cleaning the data does</h2><p>Lower is better, scored on unseen trips</p>
      ${row("Demand forecast", "Strict cleaning hurts. Error in trips (RMSE)", bar(arms.count_aware.rmse, 23, trips(arms.count_aware.rmse), "only non-trips removed", "m"),
        bar(arms.raw.rmse, 23, trips(arms.raw.rmse), "raw records"), bar(arms.strict.rmse, 23, trips(arms.strict.rmse), "all flagged removed"))}
      ${row("Fare model", "Cleaning is essential. Average miss per trip", bar(fares.filtered.mae, 23, usd(fares.filtered.mae), "clean trips", "m"), bar(fares.raw.mae, 23, usd(fares.raw.mae), "raw records"))}
      </section><div class="key"><span><i style="background:var(--accent-fill)"></i>This project</span><span><i style="background:#5f626a"></i>Alternative</span><span><i style="box-shadow:inset 0 0 0 1.5px #92979f"></i>Limit set by chance</span></div>`);
    await card(page, "results", 92);
  },

  // Four 16:10 views of the dashboard, each cut at its own heading.
  async shots() {
    const frame = `.bar { display: none !important } .study, .year { padding-top: 40px !important } .year-facts, .year details, .shot ~ * { visibility: hidden }`;
    await Promise.all([
      ["year", "/", "#year", async () => {}],
      ["forecast", "/forecast/", "#explorer", async (page) => page.evaluate(() => {
        const week = [...document.querySelectorAll("select")].find((s) => [...s.options].some((o) => /Thanksgiving/.test(o.text)));
        week.value = [...week.options].find((o) => /Thanksgiving/.test(o.text)).value;
        week.dispatchEvent(new Event("change", { bubbles: true }));
      })],
      ["patterns", "/patterns/", "#week", async () => {}],
      ["routes", "/patterns/", "#routes", async () => {}],
    ].map(async ([name, path, section, act]) => {
      const page = await open(path, 1280, 800, frame);
      const cut = async () => {
        await page.$eval(section, (e) => { e.classList.add("shot"); scrollTo({ top: e.getBoundingClientRect().top + scrollY, behavior: "instant" }); });
        await page.waitForTimeout(900);
      };
      await cut();
      await act(page);
      await cut(); // charts further up that drew late have moved the section
      await page.screenshot({ path: join(TMP, `${name}.png`) });
      await page.close();
      ffmpeg("-i", join(TMP, `${name}.png`), "-vf", "scale=1600:-2:flags=lanczos", "-c:v", "libwebp", "-quality", "86", join(OUT, `shot-${name}.webp`));
    }));
  },

  // One day on the map, hour by hour. The clock is ours, so every frame is even.
  async preview() {
    const page = await open("/", 1440, 900, "", { deviceScaleFactor: 1, reducedMotion: "no-preference" });
    await goTo(page, "2025-05-08", 0);
    await page.waitForTimeout(800);
    await page.clock.install();
    const frames = 5, dir = join(TMP, "day");
    mkdirSync(dir);
    let n = 0;
    for (let hour = 0; hour < 24; hour++) {
      await setHour(page, hour);
      for (let k = 0; k < frames; k++) {
        await page.clock.runFor(110);
        await page.screenshot({ path: join(dir, `${String(n++).padStart(3, "0")}.png`) });
      }
    }
    await page.close();
    ffmpeg("-framerate", "12", "-i", join(dir, "%03d.png"), "-vf", "scale=1080:-2:flags=lanczos", "-c:v", "libwebp_anim", "-quality", "58", "-loop", "0", join(OUT, "preview.webp"));
    ffmpeg("-i", join(dir, `${18 * frames + frames - 1}.png`.padStart(7, "0")), "-vf", "scale=1080:-2:flags=lanczos", "-c:v", "libwebp", "-quality", "86", join(OUT, "preview-still.webp"));
  },

  // A taxi's checker stripe that is also data: four columns an hour, midnight to midnight, stronger for more pickups.
  strips() {
    const week = json("eda").hour_by_weekday, max = Math.max(...week.flat());
    ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].forEach((day, d) => {
      const hours = week[d].map((v, h) => `<path fill-opacity="${(0.1 + (0.9 * v) / max).toFixed(2)}" d="${[0, 1, 2, 3].map((c) => `M${(h * 4 + c) * 10} ${(c % 2) * 10}h10v10h-10z`).join("")}"/>`);
      writeFileSync(join(OUT, `strip-${day}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 20" fill="#f5b400">${hours.join("")}</svg>\n`);
    });
  },

  // Black line icons on a taxi-yellow plate, so they read on white and on black.
  icons() {
    mkdirSync(join(OUT, "icons"), { recursive: true });
    const set = {
      map: `<path d="m12 4 8 4-8 4-8-4z"/><path d="M4 8v7l8 4 8-4V8M12 12v7"/>`,
      patterns: `<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>`,
      records: `<path d="M6 4h12v16l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 20z"/><path d="M9 9h6M9 12.5h6"/>`,
      model: `<circle cx="12" cy="6" r="2"/><circle cx="6.5" cy="17.5" r="2"/><circle cx="17.5" cy="17.5" r="2"/><path d="m11 7.8-3.6 8M13 7.8l3.6 8"/>`,
      forecast: `<path d="M4 17.5 9 11l3.5 3L16 8.5"/><path d="m16 8.5 4-3.5" stroke-dasharray="1.5 2.8"/><path d="M4 20.5h16"/>`,
      method: `<path d="M8 4 5 20M16 4l3 16M12 5v2.5M12 11v2.5M12 17v2.5"/>`,
      holiday: `<rect x="4.5" y="6" width="15" height="13.5" rx="2"/><path d="M4.5 10.5h15M8.5 4v3.5M15.5 4v3.5M10 13.5l4 3.5M14 13.5 10 17"/>`,
      broken: `<path d="M12 4.5 20.5 19h-17z"/><path d="M12 10v4M12 16.4v.1"/>`,
      empty: `<path d="M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5z"/><path d="M14 14h5v5h-5z" stroke-dasharray="1.5 2.6"/>`,
    };
    for (const [name, body] of Object.entries(set)) writeFileSync(join(OUT, "icons", `${name}.svg`),
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -6 36 36" fill="none" stroke="#000" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="-6" y="-6" width="36" height="36" rx="9" fill="#ffdf00" stroke="none"/>${body}</svg>\n`);
  },
};

const only = process.argv.slice(2);
for (const name of only) if (!parts[name]) throw new Error(`unknown part "${name}": use ${Object.keys(parts).join(" | ")}`);
try {
  // Parts share nothing but the browser, so they run side by side.
  await Promise.all(Object.entries(parts).filter(([name]) => !only.length || only.includes(name)).map(async ([name, run]) => { await run(); console.log("built", name); }));
} finally { await browser.close(); }
