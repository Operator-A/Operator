// Checks the charts (docs/charts.md, decided 2026-12-07: charts come from a chart library, never by hand). Run: npm run check:charts
// 1. The visx charts in dashboard/components/charts.tsx: part heights, value ranges, and that each draws on the server
//    (no hooks, so a server component adds no client JavaScript for it).
// 2. No hand-made chart is left: no <polyline>, and no chart made of sized <i>/<div> bars, outside charts.tsx.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ColumnChart, LineChart, SplitBar, partPct, spread } from "../dashboard/components/charts";

// ---- part heights: a share of the tallest column, any value shows at least the minimum, nothing for zero
assert.equal(partPct(200, 200, 4), 100, "the tallest is the full height");
assert.equal(partPct(50, 200, 4), 25);
assert.equal(partPct(1, 1000, 4), 4, "a small day still shows");
assert.equal(partPct(0, 200, 4), 0, "zero draws nothing");
assert.equal(partPct(5, 0, 4), 0, "no scale, nothing");
assert.equal(partPct(-3, 10, 4), 0);
assert.deepEqual(spread([3, 9, 5]), [3, 9]);
assert.deepEqual(spread([5, 5]), [4, 6], "a flat line sits mid-box");

// ---- they draw on the server
const cols = renderToStaticMarkup(createElement(ColumnChart, { height: 150, label: "Runs", cols: [
  { key: "a", tip: "Mon: 2 runs", segs: [{ value: 2, cls: "ok" }, { value: 1, cls: "bad" }] },
  { key: "b", kind: "gap", tip: "not saved" }, { key: "c", kind: "track" }, { key: "d", kind: "blank" },
] }));
assert.match(cols, /^<svg[^>]*role="img"[^>]*aria-label="Runs"/, "an image with its words");
assert.match(cols, /<title>Mon: 2 runs<\/title>/, "the tooltip");
assert.match(cols, /<g class="ok"><rect[^>]*y="51.3"[^>]*height="98.7"[^>]*rx="0"/, "the bottom part is square-topped under another");
assert.match(cols, /<g class="bad"><rect[^>]*y="0"[^>]*height="49.3"[^>]*rx="4"/, "the top part sits above a 2px gap with a rounded top, and the tallest column fits");
assert.match(cols, /x="[\d.]+%"/, "positions are shares of the width, so the chart fills any card");
assert.match(cols, /class="ch-col gap"/); assert.match(cols, /class="ch-col track"/);
assert.equal((cols.match(/class="ch-col[ "]/g) ?? []).length, 3, "a day still to come draws nothing");

const split = renderToStaticMarkup(createElement(SplitBar, { height: 12, label: "3 as-is", parts: [{ value: 3, cls: "g" }, { value: 0, cls: "a" }, { value: 1, cls: "r" }] }));
assert.match(split, /class="visx-bar g"[^>]*x="0%"[^>]*width="75%"/, "three of four");
assert.match(split, /class="visx-bar r"[^>]*x="75%"[^>]*width="25%"/, "an empty part is left out");
assert.equal((split.match(/ch-cut/g) ?? []).length, 1, "one cut between two parts");

const line = renderToStaticMarkup(createElement(LineChart, { w: 400, h: 150, xDomain: [0, 29], yDomain: [10, 40], yRange: [134, 16], target: 40, targetWord: "Target 40", dots: "all", label: "Goal",
  pts: [{ x: 0, y: 10, tip: "Oct 28: 10" }, { x: 29, y: 30, tip: "Nov 26: 30" }] }));
assert.match(line, /<path[^>]*d="M0,134L400,55\.3/, "visx scales the readings: lowest at the bottom, today at the right");
assert.match(line, /class="visx-line ch-tgt"[^>]*y1="16"/, "the target at the top");
assert.match(line, /<circle[^>]*r="5"[^>]*class="ch-now"><title>Nov 26: 30<\/title>/, "today's point is marked");

// ---- no hand-made charts left
const SKIP = new Set(["node_modules", ".git", ".next", ".schemas"]);
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  if (SKIP.has(n)) return [];
  return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(n) ? [p] : [];
});
const problems: string[] = [];
for (const f of ["app", "dashboard"].flatMap(walk)) {
  if (f === join("dashboard", "components", "charts.tsx")) continue;
  const src = readFileSync(f, "utf8");
  if (/<polyline\b/.test(src)) problems.push(`${f}: a hand-drawn <polyline> chart. Draw it with LineChart from dashboard/components/charts.tsx.`);
  // a bar sized by its value: an <i> given a height, or a part whose flex grows by a number from the data
  if (/<i\b[^>]*style=\{\{\s*height:/.test(src) || /style=\{\{\s*flex:\s*[a-zA-Z_`]/.test(src)) problems.push(`${f}: bars sized by hand (style height/flex). Draw them with ColumnChart or SplitBar from dashboard/components/charts.tsx.`);
}
assert.deepEqual(problems, [], problems.join("\n"));
console.log("check:charts ok");
