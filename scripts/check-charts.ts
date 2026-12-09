// Checks the charts (docs/charts.md, decided 2026-12-07: charts come from a chart library, never by hand). Run: npm run check:charts
// 1. The visx charts in dashboard/components/charts.tsx: part heights, value ranges, and that each draws on the server
//    (no hooks, so a server component adds no client JavaScript for it).
// 2. What a line chart shows besides its line (core/chart-rules.ts): range, gaps, quiet stretch, change, gap to target.
// 3. No hand-made chart is left: no <polyline>, and no chart made of sized <i>/<div> bars, outside charts.tsx.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ColumnChart, LineChart, SplitBar, Sparkline, linePoints, partPct } from "../dashboard/components/charts";
import { fitRange, gapWords, lineHead, lineView, moveTone, quiet, splitGaps, weekChange, decimalsOf } from "../core/chart-rules";

// ---- part heights: a share of the tallest column, any value shows at least the minimum, nothing for zero
assert.equal(partPct(200, 200, 4), 100, "the tallest is the full height");
assert.equal(partPct(50, 200, 4), 25);
assert.equal(partPct(1, 1000, 4), 4, "a small day still shows");
assert.equal(partPct(0, 200, 4), 0, "zero draws nothing");
assert.equal(partPct(5, 0, 4), 0, "no scale, nothing");
assert.equal(partPct(-3, 10, 4), 0);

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

// ---- useful charts slice 1 (decided 2026-12-09): what a line shows besides its line, worked out in code
const D = 864e5, T0 = Date.parse("2026-12-09T13:00:00Z");
// the range fits the readings; 0 when it's close; a far target is named, a near one drawn
const far = fitRange([0.9, 2.3, 1.3, 1], 12);
assert.equal(far.lo, 0, "small positive readings start at 0, so 1 isn't read as a big swing");
assert.ok(far.hi > 2.3 && far.hi < 3, "the line fills the chart");
assert.equal(far.targetOff, "above", "a target more than twice the readings' range away is named, not drawn");
assert.ok(far.all && far.all.hi >= 12, "Show the target has a range that fits it in");
const near = fitRange([4, 5, 7], 6);
assert.equal(near.targetOff, null, "a target among the readings is drawn");
assert.ok(near.lo <= 4 && near.hi >= 7);
assert.equal(fitRange([100, 104], 50).targetOff, "below", "far below is named too");
const flatR = fitRange([5, 5], null);
assert.ok(flatR.lo < 5 && flatR.hi > 5, "a flat line sits inside the range");
assert.ok(fitRange([200, 210], null).lo > 100, "readings far from 0 don't start at 0");
// gaps: readings more than 2 days apart get a dotted join
const g = splitGaps([{ t: 0, v: 1 }, { t: D, v: 1 }, { t: 6 * D, v: 2 }, { t: 7 * D, v: 2 }]);
assert.equal(g.runs.length, 2); assert.equal(g.gaps.length, 1);
assert.deepEqual(g.gaps[0].map((p) => p.t), [D, 6 * D]);
assert.equal(splitGaps([{ t: 0, v: 1 }, { t: 2 * D, v: 1 }]).gaps.length, 0, "two days apart is not a gap");
// quiet: more than 2 days without a reading, and why
const day = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
assert.equal(quiet(T0 - 2 * D, T0, null, day), null, "two days isn't quiet");
const q = quiet(T0 - 12 * D, T0, { orgOn: true, onDuty: true, lastRunAt: T0 - 12 * D, name: "Ada" }, day)!;
assert.equal(q.badge, "No reading for 12 days"); assert.equal(q.title, "No readings since Nov 27"); assert.equal(q.sub, "Ada hasn’t run since then");
assert.equal(quiet(T0 - 5 * D, T0, { orgOn: false, onDuty: true, lastRunAt: null, name: "Ada" }, day)?.sub, "Your business is switched off");
assert.equal(quiet(T0 - 5 * D, T0, { orgOn: true, onDuty: false, lastRunAt: null, name: "Ada" }, day)?.sub, "Ada is off duty");
assert.equal(quiet(T0 - 5 * D, T0, { orgOn: true, onDuty: true, lastRunAt: T0 - D, name: "Ada" }, day)?.sub, "Ada’s runs since then didn’t count it");
// the week's change is on about a week before the latest, wherever the latest is
const wc = weekChange([{ t: 0, v: 5 }, { t: 3 * D, v: 9 }, { t: 7 * D, v: 7 }, { t: 10 * D, v: 4 }]);
assert.deepEqual(wc, { from: { t: 3 * D, v: 9 }, delta: -5 });
assert.equal(weekChange([{ t: 0, v: 1 }, { t: 2 * D, v: 2 }]), null, "nothing a week back, no change");
assert.equal(moveTone(-1, "up"), "bad"); assert.equal(moveTone(-1, "down"), "good"); assert.equal(moveTone(0, "up"), null);
// the gap in words, both ways
const w = (n: number) => String(Math.round(n * 10) / 10);
assert.deepEqual(gapWords(1, 12, "up", w), { text: "11 short of the target of 12", met: false });
assert.deepEqual(gapWords(7, 6, "up", w), { text: "1 over the target of 6", met: true });
assert.deepEqual(gapWords(9, 5, "down", w), { text: "4 over the target of 5", met: false });
assert.deepEqual(gapWords(3, 5, "down", w), { text: "2 under the target of 5", met: true });
assert.deepEqual(gapWords(5, 5, "down", w), { text: "At the target of 5", met: true });
assert.equal(decimalsOf([1, 2, 3]), 0); assert.equal(decimalsOf([0.9, 2.3]), 1); assert.equal(decimalsOf([0.25]), 2);
const head = lineHead([{ t: T0 - 19 * D, v: 2.3 }, { t: T0 - 12 * D, v: 1 }], { target: 12, better: "up", word: w, dayWord: day, now: T0 });
assert.deepEqual(head.change, { text: "↓ 1.3 from Nov 20", tone: "bad" });
assert.equal(head.badge, "No reading for 12 days");

// ---- the line chart draws on the server, to the mockup
const view = lineView({ pts: [{ t: T0 - 26 * D, v: 0.9 }, { t: T0 - 25 * D, v: 0.9 }, { t: T0 - 17 * D, v: 2.3 }, { t: T0 - 13 * D, v: 1.3 }, { t: T0 - 12 * D, v: 1 }],
  now: T0, target: 12, better: "up", word: w, dayWord: day, quietWhy: { orgOn: true, onDuty: true, lastRunAt: null, name: "Ada" } });
assert.equal(view.xTicks.length, 5, "a date a week along the bottom");
assert.equal(view.lastTone, "bad");
const line = renderToStaticMarkup(createElement(LineChart, { view, height: 230, label: "Runway" }));
assert.match(line, /role="img" aria-label="Runway"/, "an image with its words");
assert.match(line, /class="tc-yax"[^>]*>(<span[^>]*>[\d.]+<\/span>){3,}/, "a value axis with round numbers");
assert.equal((line.match(/class="visx-line tc-grid"/g) ?? []).length, (line.match(/class="tc-yax"[\s\S]*?<\/div>/)![0].match(/<span/g) ?? []).length, "a gridline per axis value");
assert.match(line, /class="visx-linepath tc-gap"/, "the days with no reading are dotted");
assert.match(line, /class="visx-bar tc-quiet"/, "the quiet stretch is shaded");
assert.match(line, /No readings since Nov 27<\/b><span>Ada hasn’t run since then/, "and says why");
assert.match(line, /class="tc-off above">Target 12 ↑ above this view/, "a far target is named");
assert.doesNotMatch(line, /tc-tgt"/, "and not drawn");
assert.match(line, /class="tc-lab now bad"[^>]*>1<\/b>/, "the latest value is labelled, colored by its gap");
assert.match(line, /class="tc-lab"[^>]*>2.3<\/b>/, "the high point is labelled");
const shown = renderToStaticMarkup(createElement(LineChart, { view, height: 230, label: "Runway", showTarget: true, band: true }));
assert.match(shown, /class="visx-line tc-tgt"/, "Show the target draws it");
assert.match(shown, /class="visx-bar tc-band"/, "with its short side shaded");
assert.doesNotMatch(shown, /tc-off/);
const hp = linePoints(view, 230);
assert.equal(hp.length, 5); assert.ok(hp.every((p) => p.left >= 0 && p.left <= 100 && p.top >= 0 && p.top <= 206), "hover points sit inside the plot");
assert.equal(hp[4].note, "11 short of the target of 12", "each hover says its gap");
const spark = renderToStaticMarkup(createElement(Sparkline, { vals: [12, 13, 15, 18], label: "Repeat" }));
assert.match(spark, /low 12<\/span><span class="tc-hi">high 18/, "the sparkline marks low and high");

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
