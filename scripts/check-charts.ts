// Checks the charts (docs/charts.md, decided 2026-12-07: charts come from a chart library, never by hand). Run: npm run check:charts
// 1. The visx charts in dashboard/components/charts.tsx: what a column chart shows (runs, money per day, cost this month),
//    value ranges, and that each draws on the server
//    (no hooks, so a server component adds no client JavaScript for it).
// 2. What a line chart shows besides its line (core/chart-rules.ts): range, gaps, quiet stretch, change, gap to target.
// 3. No hand-made chart is left: no <polyline>, and no chart made of sized <i>/<div> bars, outside charts.tsx.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ColumnChart, LineChart, SplitBar, Sparkline, colPoints, linePoints } from "../dashboard/components/charts";
import { costColumns, draftsHead, flowColumns, sharesOf, splitRows, fitRange, gapWords, lineHead, lineView, moveTone, quiet, runsColumns, splitGaps, weekChange, decimalsOf } from "../core/chart-rules";

// ---- useful charts slice 2 (decided 2026-12-09): column charts, worked out in code
const dw = (k: string) => k.slice(5);
const runBars = Array.from({ length: 14 }, (_, i) => ({ key: `2026-12-${String(i + 1).padStart(2, "0")}`, finished: i < 7 ? 2 : 4, failed: i === 13 ? 1 : 0 }));
const rc = runsColumns(runBars, dw);
assert.deepEqual([rc.head.big, rc.head.sub, rc.head.bad], ["29", "runs in the last 7 days", "1 failed"]);
assert.deepEqual(rc.head.change, { text: "↑ 15 vs the week before", tone: "good" }, "set against the 7 days before");
assert.equal(rc.view.cols.filter((c) => c.faded).length, 7, "the week before is faded");
assert.deepEqual([rc.view.cols[13].value, rc.view.cols[13].note], ["5 runs", "4 finished · 1 failed"], "what its hover says");
assert.deepEqual(rc.view.refs.map((r) => [r.word, r.from]), [["avg 4.1/day", 7]], "the last 7 days' average, over those days");
assert.deepEqual(rc.view.xTicks.map((t) => t.label), ["12-01", "12-07", "Today"]);
assert.equal(rc.view.hi, 5, "the tallest column sets the top");
assert.equal(runsColumns(runBars.slice(7), dw).head.change, null, "no week before, no change");
assert.equal(runsColumns(runBars.map((b) => ({ ...b, finished: 0, failed: 0 })), dw).view.refs.length, 0, "no runs, no average");

// a number per day that adds up: gaps never 0, a 7-day average, total and change on the days before, best day
const fd = Array.from({ length: 28 }, (_, i) => ({ key: `2026-11-${String(i + 1).padStart(2, "0")}`, v: i === 20 ? null : i < 14 ? 100 : 150 + (i === 25 ? 100 : 0) }));
const fc = flowColumns(fd, { window: 14, money: true, noun: "revenue", dayWord: dw });
assert.equal(fc.view.cols.length, 14, "only the window is drawn");
assert.deepEqual([fc.view.cols[6].kind, fc.view.cols[6].value], ["gap", "No reading"], "a day with nothing saved is a gap, never 0");
assert.equal(fc.head.big, "$2,050", "the saved days add up");
assert.deepEqual(fc.head.change, { text: "↑ 46% vs the 14 before", tone: "good" });
assert.equal(fc.head.extra, "best day $250, 11-26");
assert.equal(fc.view.avg.length, 14, "the days before feed the average from the first day");
assert.equal(fc.view.avg[0].v, (100 * 6 + 150) / 7, "the average of the saved days among the last 7");
assert.equal(fc.view.avg[6].v, (150 * 6) / 6, "a gap is left out of the average, not counted as 0");
const fShort = flowColumns(fd.slice(-14), { window: 14, money: false, noun: "orders", dayWord: dw });
assert.equal(fShort.head.change, null, "no days before, no change");
assert.equal(fShort.view.avg[0].i, 2, "with no days before, the average starts once 3 days are in it");
assert.equal(fShort.head.big, "2,050", "a count has no dollar sign");

// cost per day this month: the budget drawn when it fits, named when it would flatten the columns
const cents = [30, 20, 0, null, null];
const cc = costColumns(cents, { budget: 1, monthWord: "December", dayWord: (d) => `Dec ${d}` });
assert.equal(cc.view.refs.length, 0); assert.equal(cc.view.refOff, "Budget $1.00 a day ↑", "a budget past 2.5x the priciest day is named");
assert.deepEqual([cc.head.big, cc.head.extra], ["$0.50", "on pace for $0.83 · budget $1.00 a day"]);
assert.equal(costColumns(cents, { budget: 0.5, monthWord: "December", dayWord: (d) => `Dec ${d}` }).view.refs[0].word, "$0.50 daily budget");
assert.equal(costColumns([null, null], { budget: 1, monthWord: "December", dayWord: (d) => `Dec ${d}` }).head.extra, "budget $1.00 a day", "no days yet, no pace");

// ---- they draw on the server
const cols = renderToStaticMarkup(createElement(ColumnChart, { view: rc.view, height: 176, label: "Runs" }));
assert.match(cols, /^<div class="tc tcc"/);
assert.match(cols, /<svg[^>]*role="img"[^>]*aria-label="Runs"/, "an image with its words");
assert.match(cols, /class="tcc-col faded"/, "the week before is faded");
assert.match(cols, /<g class="bad"><rect[^>]*rx="[\d.]+"/, "the top part has a rounded top");
assert.match(cols, /x="[\d.]+%"/, "positions are shares of the width, so the chart fills any card");
assert.match(cols, /class="tc-yax"[^>]*><span[^>]*>0<\/span>/, "a value axis from 0");
assert.match(cols, /tcc-ref avg/); assert.match(cols, /class="tcc-ref-w avg"[^>]*>avg 4.1\/day</);
assert.match(cols, /class="last"[^>]*>Today</, "the last date sits at the right edge");
const fcols = renderToStaticMarkup(createElement(ColumnChart, { view: fc.view, height: 176, label: "Revenue" }));
assert.match(fcols, /class="visx-bar tcc-gap"/, "a gap is a dashed stub");
assert.match(fcols, /class="visx-linepath tcc-avg"/, "the 7-day average is a line");
assert.match(fcols, /<span[^>]*>\$\d/, "a money axis");
const ccols = renderToStaticMarkup(createElement(ColumnChart, { view: cc.view, height: 132, label: "Cost" }));
assert.match(ccols, /class="visx-bar tcc-stub"/, "days still to come are stubs"); assert.match(ccols, /class="tc-off above">Budget \$1.00 a day ↑/);
const mini = renderToStaticMarkup(createElement(ColumnChart, { view: rc.view, height: 22, label: "Mini", mini: true }));
assert.ok(mini.includes('class="tc tcc mini"') && !mini.includes("tc-yax") && !mini.includes("tc-xax") && !mini.includes("tc-grid-b"), "a mini chart is columns only");
const cp = colPoints(rc.view, 176);
assert.equal(cp.length, 14); assert.ok(cp[13].left > 90 && cp[13].left < 100 && cp[13].top >= 16 && cp[13].top < 152, "hover sits on the column's top");
assert.equal(colPoints(cc.view, 132).length, 3, "no hover on days to come");

const split = renderToStaticMarkup(createElement(SplitBar, { height: 12, label: "3 as-is", parts: [{ value: 3, cls: "g" }, { value: 0, cls: "a" }, { value: 1, cls: "r" }] }));
assert.match(split, /class="visx-bar g"[^>]*x="0%"[^>]*width="75%"/, "three of four");
assert.match(split, /class="visx-bar r"[^>]*x="75%"[^>]*width="25%"/, "an empty part is left out");
assert.equal((split.match(/ch-cut/g) ?? []).length, 1, "one cut between two parts");

// ---- useful charts slice 3 (decided 2026-12-09): split bars carry their counts
assert.deepEqual(sharesOf([1, 1, 1]), [34, 33, 33], "whole percents that add to 100");
assert.equal(sharesOf([15, 3, 1, 1]).reduce((a, b) => a + b, 0), 100);
assert.deepEqual(sharesOf([0, 0]), [0, 0], "an empty whole is all 0");
assert.equal(sharesOf([2, 0, 1])[1], 0, "an empty part gets no rounding share");
const dr = splitRows([{ key: "a", label: "approved as written", short: "as written", v: 15 }, { key: "e", label: "edited", short: "edited", v: 3 }, { key: "r", label: "rejected", v: 1 }, { key: "w", label: "waiting", v: 0 }], { word: String });
assert.equal(dr.total, 19);
assert.deepEqual(dr.rows.map((r) => r.onBar), ["15 as written", "3", null, null], "the count goes on a part only where it fits; the name only on a wide one");
assert.deepEqual(dr.rows.map((r) => r.pct), [79, 16, 5, 0]);
const cost = splitRows(["A", "B", "C", "D", "E", "F", "G"].map((n, i) => ({ key: n, label: n, v: [1, 7, 3, 2, 9, 0.5, 0.5][i] })), { word: (n) => `$${n.toFixed(2)}`, sort: true, top: 5, other: "Everyone else" });
assert.deepEqual(cost.rows.map((r) => r.label), ["E", "B", "C", "D", "A", "Everyone else"], "biggest first, the rest added up");
assert.equal(cost.rows[5].word, "$1.00");
assert.equal(cost.rows.reduce((t, r) => t + r.pct, 0), 100, "shares add to 100%");
assert.equal(splitRows([{ key: "a", label: "A", v: 1 }, { key: "b", label: "B", v: 1 }], { word: String, top: 1 }).rows.length, 2, "one left over is not folded into Everyone else");
assert.deepEqual(draftsHead({ asWritten: 15, total: 20 }, { asWritten: 6, total: 10 }), { big: "75%", sub: "approved as written · 20 drafts", change: { text: "Last week 60% as written. ↑ 15 points", tone: "good" } });
assert.equal(draftsHead({ asWritten: 1, total: 2 }, { asWritten: 0, total: 0 }).change, null, "no drafts the week before, no change");
assert.equal(draftsHead({ asWritten: 1, total: 2 }, { asWritten: 1, total: 2 }).change?.text, "Last week 50% as written, the same");
const lab = renderToStaticMarkup(createElement(SplitBar, { height: 36, label: "Drafts", parts: dr.rows.map((r) => ({ value: r.v, cls: r.key, label: r.onBar })) }));
assert.match(lab, /^<div class="ch-split-w"/);
assert.match(lab, /class="ch-split-l first a"[^>]*>15 as written</); assert.match(lab, /class="ch-split-l e"[^>]*>3</);
assert.equal((lab.match(/ch-split-l/g) ?? []).length, 2, "no label on a part too narrow for it");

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
