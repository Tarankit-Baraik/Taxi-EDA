import { type Benchmark, load, type Manifest } from "./data";
import { $, el, MONTHS, one, start, whole } from "./ui";

const SPLITS: [key: string, name: string, use: string][] = [
  ["train", "Learn", "The trees grow on these months."],
  ["tune", "Tune", "Twelve sets of settings compete."],
  ["calibrate", "Calibrate", "The model learns how unsure to be."],
  ["test", "Test", "The exam. No setting was chosen here."],
];

void start("#split", async () => {
  const [m, b] = await Promise.all([load<Manifest>("manifest.json"), load<Benchmark>("benchmark.json")]);
  const day = (stamp: string) => `${MONTHS[Number(stamp.slice(5, 7)) - 1]} ${Number(stamp.slice(8, 10))}`;
  const days = ([from, to]: [string, string]) => (Date.parse(to.replace(" ", "T")) - Date.parse(from.replace(" ", "T"))) / 864e5;
  $("#split-bar").append(...SPLITS.map(([key]) => el("i", { class: key, style: `flex-grow:${days(m.splits[key])}` })));
  $("#split-list").append(...SPLITS.map(([key, name, use]) =>
    el("div", {}, el("dt", {}, el("i", { class: key }), name), el("dd", {}, el("b", {}, m.splits[key].map(day).join(" to ")), el("br"), use))));

  const { h1, h24 } = b.intervals, missed = (start: string) => whole.format(b.segments.find((x) => x.name.startsWith(start))!.h1.wape);
  const notes: [string, string][] = [
    ["The riders nobody counted", "A record exists only if a ride happened. Whoever gave up and walked, or took another service, is missing."],
    ["One year of memory", "With 2025 alone, a yearly season and a one-off change look the same."],
    ["Unusual days", `The model had never met a Thanksgiving or a Christmas. On federal holidays its 80% range holds ${one(h1.holidays_pct)}% of hours one hour ahead and ${one(h24.holidays_pct)}% a day ahead.`],
    ["Quiet streets", `Where fewer than five cabs an hour find a rider, it misses ${missed("Quiet")}% of trips. In busy zones it misses ${missed("Busy")}%.`],
    ["Two strange hours", "On March 9, 2 am never happened. On November 2, 1 am happened twice. Neither is scored."],
    ["An exam seen in rehearsal", "An early prototype had already met November and December. No setting was picked from them, but it was not a single blind sitting."],
    ["A small head start", "The month-by-month test and the cleaning contest reuse settings picked once, in October, on lightly cleaned records. That flatters both a little."],
    ["Planted lies", "The error detector was graded on faults made by hand. Real ones may hide better, and nobody keeps a list to check against."],
    ["Chance", "Riders arrive at random. About ten trips in every hundred would be missed even by a perfect forecast."],
    ["Weeks behind", "The city publishes its records weeks later. A live forecast would need a direct line to the cabs."],
  ];
  $("#notes").append(...notes.map(([term, text]) => el("div", {}, el("dt", {}, term), el("dd", {}, text))));
  $("#build").textContent = `Made with DuckDB ${m.packages.duckdb}, XGBoost ${m.packages.xgboost} and scikit-learn ${m.packages["scikit-learn"]} on ` +
    `${new Date(m.generated_at).toLocaleDateString("en-US", { dateStyle: "long" })}. Run it again from the same seed, ${m.seed}, and the numbers come out the same.`;
});
