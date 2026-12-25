import { test as base, expect } from "@playwright/test";

const PAGES = ["/", "/patterns/", "/records/", "/model/", "/forecast/", "/method/"];

// Safari refuses to prefetch over plain http, which only a local test uses.
// Firefox reports the fade between pages as an error when it skips it because the new page is still hidden.
const HARMLESS = /^Prefetch request denied|Skipped ViewTransition due to document being hidden/;

/** Any script error or missing file fails the test it happens in. */
const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !HARMLESS.test(m.text()) && errors.push(m.text()));
    await use(page);
    expect(errors).toEqual([]);
  },
});

/** Stop at every section, as a reader does, until it has loaded. */
const visit = async (page) => {
  for (const section of await page.locator("main section").all()) {
    await section.evaluate((s) => s.scrollIntoView({ behavior: "instant" }));
    await expect.poll(() => section.evaluate((s) => [...s.querySelectorAll("[id]")]
      .filter((e) => /-(bars|text|table|more|note)$/.test(e.id) && !e.closest("details") && !e.textContent.trim()).map((e) => e.id)), { timeout: 15_000 }).toEqual([]);
  }
};

for (const path of PAGES) {
  test(`${path} fills every section and fits the screen`, async ({ page }) => {
    await page.goto(path);
    await visit(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(await page.locator("body").innerText()).not.toMatch(/undefined|\bNaN\b|Infinity|\[object/);
  });

  test(`${path} has no control that does nothing`, async ({ page }) => {
    test.skip(path === "/" || path === "/method/", "the map has its own test, and the method page has no controls");
    await page.goto(path);
    await visit(page);
    const dead = await page.evaluate(async () => {
      const dead = [], wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const look = (n) => n.innerText + [...n.querySelectorAll("canvas")].map((c) => c.toDataURL()).join() + [...n.querySelectorAll("svg, [style]")].map((e) => e.outerHTML).join();
      for (const control of document.querySelectorAll("main :is(select, input, summary)")) {
        const section = control.closest("section"), name = `${section.id} ${control.id || control.value || control.textContent}`;
        section.scrollIntoView({ behavior: "instant" });
        if (control.type === "radio" && control.checked) continue; // reached by way of its neighbour
        await wait(150);
        const before = look(section);
        if (control.matches("select")) control.value = [...control.options].find((o) => !o.selected).value;
        if (control.type === "range") control.value = control.value === control.min ? control.max : control.min;
        if (control.matches("select, [type=range]")) for (const type of ["input", "change"]) control.dispatchEvent(new Event(type, { bubbles: true }));
        else control.click();
        let tries = 0;
        while (look(section) === before && ++tries < 30) await wait(100);
        if (tries === 30) dead.push(name);
      }
      return dead;
    });
    expect(dead).toEqual([]);
  });
}

test("the map answers to its controls", async ({ page, isMobile }) => {
  await page.goto("/");
  const total = page.locator("#now-total"), zone = page.locator("#zone"), first = page.locator("#zone-top button").first();
  await expect(first).toBeVisible();
  const drawn = () => page.evaluate(() => document.querySelector("#city canvas").toDataURL());
  const changes = async (act) => {
    const before = await drawn();
    await act();
    await expect.poll(async () => (await drawn()) === before).toBe(false);
    await page.waitForTimeout(700); // let the camera come to rest
  };
  // The scale keeps its height while it is empty. Without that, the map starts at a different place on some loads.
  const [full, empty] = await page.evaluate(() => {
    const legend = document.querySelector("#legend"), full = legend.offsetHeight, kept = [...legend.children];
    legend.replaceChildren();
    const empty = legend.offsetHeight;
    legend.append(...kept);
    return [full, empty];
  });
  if (!isMobile) expect(Math.abs(full - empty)).toBeLessThanOrEqual(1);

  const evening = await total.textContent();
  await changes(() => page.locator("#hour").fill("3"));
  await expect(total).not.toHaveText(evening);
  await changes(() => page.locator("#day-next").click());
  await expect(page.locator("#date")).toHaveValue("2025-11-20");
  for (const layer of ["predicted", "error", "actual"]) await changes(() => page.locator(`[name=layer][value=${layer}]`).check({ force: true }));
  for (const name of ["in", "a", "d", "tilt", "reset"]) await changes(() => page.locator(`#tools [data-map=${name}]`).click());

  await changes(() => zone.evaluate((e) => { e.value = "132"; e.dispatchEvent(new Event("change", { bubbles: true })); }));
  await expect(page.locator("#zone-roads")).toContainText("Where riders go");
  await changes(() => first.click());
  await expect(zone).not.toHaveValue("132");

  await page.locator("#play").click();
  await expect(page.locator("#hour")).not.toHaveValue("3");
  await page.locator("#play").click();
});

test("a quiet zone points to busy neighbours", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#zone-top button").first()).toBeVisible();
  const empty = await page.evaluate(() => {
    const zone = document.querySelector("#zone"), empty = [];
    for (const o of zone.options) {
      zone.value = o.value;
      zone.dispatchEvent(new Event("change", { bubbles: true }));
      if (document.querySelectorAll("#zone-top button").length < 3) empty.push(o.textContent);
    }
    return empty;
  });
  expect(empty).toEqual([]);
});

test("every jump link lands on its heading", async ({ page }) => {
  await page.goto("/forecast/");
  for (const link of await page.locator(".jumps a").all()) {
    await link.click();
    const heading = page.locator(`${await link.getAttribute("href")} h2`);
    await page.waitForTimeout(900); // sections above may still be filling in
    await expect(heading).toBeInViewport();
  }
});

test("the theme stays when the page changes", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" }); // leaving during a download would log a network error
  const root = page.locator("html"), before = await root.getAttribute("data-theme"), theme = before === "dark" ? "light" : "dark";
  await page.evaluate(() => { for (let i = 0; i < 3; i++) document.querySelector(".daynight").click(); });
  await expect(root).toHaveAttribute("data-theme", theme);
  await page.goto("/method/");
  await expect(root).toHaveAttribute("data-theme", theme);
});
