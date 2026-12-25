import { defineConfig } from "vite";

const PAGES = [
  ["/", "Map"], ["/patterns/", "Patterns"], ["/records/", "Records"],
  ["/model/", "Model"], ["/forecast/", "Forecast"], ["/method/", "Method"],
];

const head = `
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <link rel="icon" href="/art/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/art/favicon.png">
  <link rel="preload" href="/node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/src/style.css">
  <script>
    // Runs before the first paint, so the page never flashes the wrong theme.
    document.documentElement.dataset.theme = localStorage.getItem("theme") ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  </script>
  <script type="speculationrules">{"prefetch":[{"where":{"href_matches":"/*"},"eagerness":"moderate"}]}</script>`;

const header = (current) => `
  <a class="skip" href="#main">Skip to content</a>
  <header class="bar">
    <a class="logo" href="/"><img src="/art/logo.svg" width="96" height="40" alt="Taxi: New York demand 2025, home"></a>
    <nav aria-label="Pages"><ul>${PAGES.map(([href, name]) => `<li><a href="${href}"${href === current ? ' aria-current="page"' : ""}>${name}</a></li>`).join("")}</ul></nav>
  </header>
  <button class="daynight" type="button" aria-label="Switch to dark mode">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path class="moon" stroke="none" d="M20.5 14.2A8.7 8.7 0 0 1 9.8 3.5a8.7 8.7 0 1 0 10.7 10.7z"/>
    <g class="sun"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.5 1.5M17.1 17.1l1.5 1.5M5.4 18.6l1.5-1.5M17.1 6.9l1.5-1.5"/></g></svg>
  </button>`;

const footer = `
  <footer>
    <p>Data: <a href="https://www.nyc.gov/site/tlc/about/tlc-trip-record-data.page">NYC Taxi and Limousine Commission trip records</a>, 2025. Pickups are trips that happened. People who gave up waiting are not in them.</p>
    <p><a href="https://github.com/Tarankit-Baraik/Taxi-EDA">Code and documentation on GitHub</a></p>
  </footer>`;

/** The buttons beside a map. The year view has nothing to zoom, so CSS hides those. */
const tools = `<div class="tools" id="$1" role="group" aria-label="View">
        <button type="button" data-map="in" aria-label="Zoom in">+</button>
        <button type="button" data-map="out" aria-label="Zoom out">−</button>
        <button type="button" data-map="tilt" aria-label="2D, show it flat">2D</button>
        <button type="button" data-map="a" aria-label="Turn left, A key"><kbd>A</kbd></button>
        <button type="button" data-map="d" aria-label="Turn right, D key"><kbd>D</kbd></button>
        <button type="button" data-map="reset" aria-label="Back to the starting view"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="5"/><path d="M10 1.5v5M10 13.5v5M1.5 10h5M13.5 10h5"/></svg></button>
      </div>`;

const layers = ["far", "mid", "near"].map((name) => `<use href="/art/skyline.svg#${name}"/>`).join("");
/** The panorama is 4800 wide and repeats. Its height sets the scale, so a wide screen sees more of the city, never its end. */
const skyline = `<svg class="skyline" viewBox="$1 88 1 312" preserveAspectRatio="xMidYMax meet" aria-hidden="true">${layers}<g transform="translate(4800)">${layers}</g></svg>`;

/** Every page shares one header, footer and skyline without a framework. */
const shell = {
  name: "shell",
  transformIndexHtml: {
    order: "pre",
    handler: (html, { path }) => html
      .replace("<!--head-->", head)
      .replace("<!--header-->", header(path.replace("index.html", "")))
      .replace("<!--footer-->", footer)
      .replace(/<!--tools ([\w-]+)-->/g, tools)
      .replace(/<!--skyline (\d+)-->/g, skyline),
  },
};

export default defineConfig({
  plugins: [shell],
  build: {
    rolldownOptions: {
      input: ["index.html", ...PAGES.slice(1).map(([href]) => `${href.slice(1)}index.html`)],
    },
  },
});
