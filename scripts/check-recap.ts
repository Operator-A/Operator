// Run recaps (docs/run-recaps.md, slice 1): the recap a finished job run opens on, made in code from the job's own steps.
// Checks the words (one line of a model's words, a list step's rows), the numbers (only tool numbers code copied into a
// step's run, never the run's own bookkeeping keys, and every runner key listed), card fields as before and after, a block
// for each step kind (gallery with picks, compare with the pick, changes waiting first, practice previews, list rows with
// "more", choices, folded words), the tiles cap, the headline and its fallback, a running run getting none, and the wiring:
// the job page reads the recap in its one round, the phone opens on the Recap tab, desktop shows it above the steps, and
// the gateway and integrations never read a recap.
// Slice 2: the owner's layout (cleanRecap keeps only what the steps can fill, a headline step that writes, number keys in
// code's shape, caps), arrange (owner's order first, hidden out), the headline from the step the owner picked, picked numbers
// on tiles with "vs last run", trends only from 3 runs and over the last 12, a saved map keeping its layout (readMap and
// saveJob, a chat save keeping the saved one), the migration additive, the editor's Recap panel and the trend line in visx.
// Slice 3: a recap as a row (the picked picture first, else the first picture, else the first number that isn't the spend,
// else none), as MCP data (agent words marked, no links), the runs list, the Overview map and its Feed showing rows read in one
// batch (one signed link per shown picture), get_job_run named, read only and dispatched, and no new send.
// Run: npm run check:recap
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RECAP_CAPS, RUN_KEYS, changeFields, changeStatus, durationWords, firstLine, hasRecap, listRows, numberWords, recapOf, toolNumbers, type RecapInput } from "../core/recap-rules";
import type { JobStep } from "../core/jobmap-rules";
import { LAYOUT_CAPS, TREND, arrange, cleanRecap, headlineSteps, layoutBlocks, trendId } from "../core/recap-layout-rules";
import { recapCard, recapForMcp, runNumbers, vsLast } from "../core/recap-rules";
import { TOOL_BY_NAME } from "../core/operator-mcp-rules";

const read = (p: string) => readFileSync(p, "utf8");

// ---- words
assert.equal(firstLine("**Found 3 pages** that need work.\nMore here."), "Found 3 pages that need work.");
assert.equal(firstLine("\n\n- First bullet\n- second"), "First bullet");
assert.equal(firstLine("DONE\nThe real line"), "The real line", "a bare DONE line is skipped");
assert.equal(firstLine("DONE: wrote two drafts"), "wrote two drafts");
assert.equal(firstLine(null), "");
assert.ok(firstLine("x".repeat(500)).length <= RECAP_CAPS.headline);
assert.ok(firstLine("x".repeat(500)).endsWith("…"));
assert.deepEqual(listRows("Here are the pages:\n- One\n* Two\n3. Three\n\nNot a row"), ["One", "Two", "Three"]);
assert.deepEqual(listRows(""), []);

// ---- numbers
assert.equal(numberWords(9.39, "usd"), "$9.39");
assert.equal(numberWords(-1250.4, "usd"), "−$1,250");
assert.equal(numberWords(0.24, "months"), "0.2 mo");
assert.equal(numberWords(12, "days"), "12 days");
assert.equal(numberWords(NaN, "count"), "—");
assert.equal(numberWords(3.14159, "count"), "3.14");
assert.deepEqual(toolNumbers({ cash_usd: 9.39, finished: 1, tool_calls: 4, spec_version: 3, hops: 2, note: "x", bad: Infinity }), [{ key: "cash_usd", value: 9.39 }]);
assert.deepEqual(toolNumbers(null), []);
assert.deepEqual(toolNumbers([1, 2]), []);
assert.equal(durationWords("2026-12-17T10:00:00Z", "2026-12-17T10:00:20Z"), "20 s");
assert.equal(durationWords("2026-12-17T10:00:00Z", "2026-12-17T10:12:00Z"), "12 min");
assert.equal(durationWords("2026-12-17T10:00:00Z", "2026-12-17T13:00:00Z"), "3 h");
assert.equal(durationWords("2026-12-17T10:00:00Z", null), "");

// every key the runner and built runs keep about themselves is a run key, so it never shows as a tool number
const runner = read("core/runner.ts");
const metricsLine = runner.split("\n").find((l) => /^\s*metrics: \{ \.\.\.numbers/.test(l));
assert.ok(metricsLine, "core/runner.ts still writes metrics: { ...numbers, ... }");
const keys = [...metricsLine!.matchAll(/\b([a-z_]+):/g)].map((m) => m[1]).filter((k) => k !== "metrics");
assert.ok(keys.length >= 8, "found the runner's keys");
for (const k of keys) assert.ok(RUN_KEYS.has(k), `runner metric "${k}" is listed in RUN_KEYS`);
assert.match(read("core/built.ts"), /spec_version/);
assert.ok(RUN_KEYS.has("spec_version"));

// ---- cards
assert.equal(changeStatus("applied"), "applied");
assert.equal(changeStatus("partial"), "applied");
assert.equal(changeStatus("proposed"), "waiting");
assert.equal(changeStatus("sent_back"), "rejected");
assert.equal(changeStatus("refused"), "failed");
assert.equal(changeStatus("something_new"), "other");
// every agent_actions status in the migrations reads as something on a recap
const statusSql = read("supabase/migrations/20261225090000_trust_levels.sql");
const inList = statusSql.match(/status in \(([^)]*)\)/i)?.[1] ?? "";
for (const s of inList.matchAll(/'([a-z_]+)'/g)) assert.notEqual(changeStatus(s[1]), "other", `status ${s[1]} is mapped`);
assert.deepEqual(changeFields({ copy: [{ field: "Description", before: "Old words", after: "New words" }], why: "skip me" }), [{ label: "Description", before: "Old words", after: "New words" }]);
assert.deepEqual(changeFields({ category: "Software", memo: "", amount: 12 }), [{ label: "Category", before: null, after: "Software" }, { label: "Amount", before: null, after: "12" }]);
assert.deepEqual(changeFields(null), []);
assert.deepEqual(changeFields("text"), []);
assert.equal(changeFields({ a: "1", b: "2", c: "3", d: "4", e: "5", f: "6" }).length, RECAP_CAPS.fields);
assert.ok(changeFields({ body: "y".repeat(2000) })[0].after.length <= RECAP_CAPS.text);

// ---- recapOf
const base = { goesIn: "", comesOut: "", doneWhen: "", waitsOn: [] as string[] };
const map: JobStep[] = [
  { ...base, key: "find", kind: "model", title: "Find pages", model: "m1", instructions: "", tools: [], shape: "list" },
  { ...base, key: "pic", kind: "picture", title: "Make pictures", model: "img", instructions: "", size: "1024x1024", count: 2 } as JobStep,
  { ...base, key: "pick", kind: "you", title: "Pick a picture", ask: "choose", options: [], unit: "", from: "pic" },
  { ...base, key: "cmp", kind: "compare", title: "Write captions", model: "m1", modelB: "m2", instructions: "" },
  { ...base, key: "act", kind: "action", title: "Propose copy", model: "m1", instructions: "", tools: [], action: "shopify_copy" },
  { ...base, key: "num", kind: "you", title: "How many sold", ask: "number", options: [], unit: "bags" },
  { ...base, key: "write", kind: "model", title: "Write the summary", model: "m1", instructions: "", tools: [], shape: "text" },
  { ...base, key: "later", kind: "you", title: "Last check", ask: "done", options: [], unit: "" },
];
const row = (key: string, idx: number, extra: Partial<RecapInput["rows"][number]> = {}): RecapInput["rows"][number] => ({ key, idx, state: "done", output: null, value: null, previews: null, action_ids: [], agent_run_id: null, cost_usd: 0, started_at: "2026-12-17T10:00:00Z", ended_at: "2026-12-17T10:01:00Z", ...extra });
const rows = [
  row("find", 0, { output: "Found these:\n- Page one\n- Page two", agent_run_id: "r1", cost_usd: 0.02 }),
  row("pic", 1),
  row("pick", 2),
  row("cmp", 3, { value: 2, previews: [{ tool: "compare:a", title: "m1", lines: ["Caption A"] }, { tool: "compare:b", title: "m2", lines: ["Caption B"] }] }),
  row("act", 4, { action_ids: ["c1", "c2", "c3"], agent_run_id: "r2" }),
  row("num", 5, { value: 42 }),
  row("write", 6, { output: "**Two pages rewritten**, one waits on you.\n\nLong write-up follows." }),
];
const input: RecapInput = {
  map, rows, practice: false, spentUsd: 0.31, startedAt: "2026-12-17T10:00:00Z", endedAt: "2026-12-17T10:09:00Z",
  metrics: { r1: { cash_usd: 9.39, finished: 1, tool_calls: 3 }, r2: { cash_usd: 1, runway_months: 0.2, actions_staged: 3 } },
  files: { pic: [{ id: "f1", name: "a.png", kind: "picture", url: "https://x/a" }, { id: "f2", name: "b.png", kind: "picture", url: null }], pick: [{ id: "f3", name: "b.png", kind: "picture", url: null }] },
  cards: {
    c1: { title: "Page one copy", preview: { copy: [{ field: "Description", before: "old", after: "new" }] }, status: "applied" },
    c2: { title: "Page two copy", preview: { copy: [{ field: "Description", before: "old2", after: "new2" }] }, status: "proposed" },
    c3: { title: "Page three copy", preview: {}, status: "rejected" },
  },
  models: { m1: "Model One", m2: "Model Two" },
};
const rc = recapOf(input);
assert.equal(rc.headline, "Two pages rewritten, one waits on you.", "headline from the last model step's first line");
assert.deepEqual(rc.from, { n: 7, title: "Write the summary" });
assert.ok(rc.tiles.length <= RECAP_CAPS.tiles);
assert.equal(rc.tiles[0].label !== "", true);
assert.equal(rc.tiles.filter((t) => t.value === "$9.39").length, 1, "a tool number shows once, from the first step that has it");
assert.ok(!rc.tiles.some((t) => /finished|tool calls|actions staged/i.test(t.label)), "run keys never show as tiles");
const kinds = rc.blocks.map((b) => b.kind);
assert.deepEqual(kinds, ["list", "gallery", "compare", "changes", "words", "choices"]);
const list = rc.blocks.find((b) => b.kind === "list");
assert.ok(list && list.kind === "list" && list.rows.join("|") === "Page one|Page two" && list.more === 0);
const gal = rc.blocks.find((b) => b.kind === "gallery");
assert.ok(gal && gal.kind === "gallery");
assert.equal(gal.files.length, 2);
assert.equal(gal.picked, 1, "the picture the owner chose is marked");
assert.equal(gal.files.find((f) => f.name === "b.png")?.picked, true);
assert.equal(gal.files.find((f) => f.name === "b.png")?.url, null, "an expired file keeps no link");
const cmp = rc.blocks.find((b) => b.kind === "compare");
assert.ok(cmp && cmp.kind === "compare");
assert.equal(cmp.picked, "b");
assert.equal(cmp.a.label, "Model One");
assert.equal(cmp.b.text, "Caption B");
const ch = rc.blocks.find((b) => b.kind === "changes");
assert.ok(ch && ch.kind === "changes");
assert.equal(ch.items[0].status, "waiting", "what waits on the owner comes first");
assert.equal(ch.counts.applied, 1);
assert.equal(ch.counts.rejected, 1);
assert.deepEqual(ch.items.find((x) => x.title === "Page one copy")?.fields, [{ label: "Description", before: "old", after: "new" }]);
const cardTile = rc.tiles.find((t) => t.label === "Cards");
assert.ok(!cardTile || (cardTile.value === "1" && cardTile.tone === "bad"), "cards tile counts what waits on you");
const choices = rc.blocks.find((b) => b.kind === "choices");
assert.ok(choices && choices.kind === "choices");
assert.deepEqual(choices.items.map((x) => x.answer), ["1 file", "42 bags"]);
assert.equal(rc.strip.length, map.length);
assert.equal(rc.strip[7].line, "not reached");
assert.match(rc.strip[0].line, /1 min/);

// a list's rows past the cap show as "more"
const many = recapOf({ ...input, map: [map[0]], rows: [row("find", 0, { output: Array.from({ length: 20 }, (_, i) => `- Row ${i}`).join("\n") })] });
const ml = many.blocks[0];
assert.ok(ml.kind === "list" && ml.rows.length === RECAP_CAPS.rows && ml.more === 20 - RECAP_CAPS.rows);

// a practice run shows its previews, never cards
const practice = recapOf({ ...input, practice: true, map: [map[4]], rows: [row("act", 0, { action_ids: ["c1"], previews: [{ tool: "shopify_copy", title: "Would change page one", lines: ["description: new words"] }] })] });
const pb = practice.blocks[0];
assert.ok(pb.kind === "changes" && pb.practice && pb.counts.preview === 1 && pb.counts.applied === 0);
assert.deepEqual(pb.items[0].fields, [{ label: "Description", before: null, after: "new words" }]);

// no model words: code writes the headline
const bare = recapOf({ ...input, map: [map[5], map[7]], rows: [row("num", 0, { value: 3 })] });
assert.equal(bare.headline, "1 of 2 steps done.");
assert.equal(bare.from, null);
assert.ok(bare.tiles.some((t) => t.label === "Spent"));

// a running run has no recap; a stopped or done one does
assert.equal(hasRecap({ state: "running" }), false);
assert.equal(hasRecap({ state: "done" }), true);
assert.equal(hasRecap({ state: "stopped" }), true);
assert.equal(hasRecap(null), false);

// ---- wiring
const page = read("app/(room)/jobs/[id]/page.tsx");
assert.match(page, /recapReads\(got\.steps\)/, "the page reads the recap's numbers and cards");
assert.match(page, /await Promise\.all\(\[[^\n]*recapReads/, "in the page's one parallel round");
assert.match(page, /recap=\{recap\}/);
const loader = read("core/recaps.ts");
assert.match(loader, /^import "server-only";/m);
assert.match(loader, /Promise\.all/);
assert.match(loader, /db\(\)/, "reads go through db()");
const jobs = read("dashboard/components/jobs.tsx");
assert.match(jobs, /<RunRecap /);
assert.match(jobs, /JobTabs[^>]*recap=\{!!recap\}/);
assert.match(jobs, /id="steps"/, "Open the map jumps to the steps");
const tabs = read("dashboard/components/jobDesk.tsx");
assert.match(tabs, /recap \? "recap" : "run"/, "a finished run opens on its recap on phone");
const css = read("app/globals.css");
assert.match(css, /\.jb-split\[data-tab="recap"\]/);
assert.match(css, /\.rc-/);
const view = read("dashboard/components/recap.tsx");
assert.ok(!/router\.refresh\(/.test(view));
assert.ok(!/"use client"/.test(view), "the recap is a server component");

// the gateway and integrations never read a recap (lint)
const lint = read("eslint.config.mjs");
for (const p of ["**/core/recaps", "**/core/recap-rules"]) assert.ok(lint.includes(`"${p}"`), `lint keeps ${p} from the gateway and integrations`);

// ---- slice 2: the owner's layout
const ids = layoutBlocks(map).map((b) => b.id);
assert.deepEqual(ids, ["find", "pic", "cmp", "act", "write", "choices"], "a block for every step that leaves something, and your choices");
assert.deepEqual(headlineSteps(map).map((h) => h.key), ["find", "cmp", "write"], "only steps that write can be the headline");
assert.equal(cleanRecap(null, map), null);
assert.equal(cleanRecap({}, map), null, "nothing to arrange leaves it to code");
assert.equal(cleanRecap("x", map), null);
const lay = cleanRecap({ order: ["act", "nope", "act", "pic", "trend:cash_usd"], hidden: ["cmp", "ghost"], headline: "pick", numbers: [{ key: "cash_usd", trend: true }, { key: "BAD KEY" }, { key: "runway_months", trend: true }, { key: "x_usd", trend: true }, { key: "step:num" }, { key: "step:find" }] }, map)!;
assert.deepEqual(lay.order, ["act", "pic", "trend:cash_usd"], "unknown and repeated ids dropped; a picked trend's id kept");
assert.deepEqual(lay.hidden, ["cmp"]);
assert.equal(lay.headline, null, "a step that doesn't write can't be the headline");
assert.deepEqual(lay.numbers, [{ key: "cash_usd", trend: true }, { key: "runway_months", trend: true }, { key: "x_usd", trend: false }, { key: "step:num", trend: false }], "at most LAYOUT_CAPS.trends trends; a step number only from a number step");
assert.equal(LAYOUT_CAPS.trends, 2);
assert.equal(cleanRecap({ numbers: Array.from({ length: 20 }, (_, i) => ({ key: `n${i}` })) }, map)!.numbers!.length, LAYOUT_CAPS.numbers);
assert.equal(cleanRecap({ headline: "write" }, map)!.headline, "write");
assert.deepEqual(arrange([{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }], { order: ["c", "a"], hidden: ["b"], headline: null, numbers: null }).map((x) => x.id), ["c", "a", "d"]);
assert.deepEqual(arrange([{ id: "a" }, { id: "b" }], null).map((x) => x.id), ["a", "b"]);

// numbers a run has: tool numbers (first step wins) and step numbers, never the run's own keys
const rn = runNumbers(map, rows, input.metrics);
assert.deepEqual(rn.map((x) => x.key), ["cash_usd", "runway_months", "step:num"]);
assert.equal(rn[0].value, 9.39);
assert.equal(vsLast(0.2, 0.5, "months"), "▼ 0.3 mo vs last run");
assert.equal(vsLast(12, 10, "usd"), "▲ $2.00 vs last run");
assert.equal(vsLast(3, 3, "count"), "same as last run");
assert.equal(vsLast(3, undefined, "count"), null);

// the owner's layout on a recap: order, hidden, headline, picked numbers with "vs last run", trends from 3 runs
const hist: { at: string; numbers: Record<string, number> }[] = [{ at: "2026-12-01T10:00:00Z", numbers: { cash_usd: 20 } }, { at: "2026-12-08T10:00:00Z", numbers: { cash_usd: 12, runway_months: 0.5 } }];
const tuned = recapOf({ ...input, history: hist, layout: { order: ["act", trendId("cash_usd")], hidden: ["cmp"], headline: "find", numbers: [{ key: "runway_months", trend: false }, { key: "cash_usd", trend: true }] } });
assert.equal(tuned.headline, "Page one", "the headline comes from the step the owner picked");
assert.deepEqual(tuned.from, { n: 1, title: "Find pages" });
assert.deepEqual(tuned.blocks.map((b) => b.id), ["act", "trend:cash_usd", "find", "pic", "write", "choices"], "owner's order first, then code's; hidden out");
assert.equal(tuned.tiles[0].label, "Runway months");
assert.equal(tuned.tiles[0].sub, "▼ 0.3 mo vs last run");
assert.equal(tuned.tiles[1].sub, "▼ $2.61 vs last run", "against the last run that had it");
const tr = tuned.blocks.find((b) => b.kind === "trend");
assert.ok(tr && tr.kind === "trend" && tr.points.length === 3 && tr.points[2].now && !tr.points[0].now);
assert.deepEqual(tr.points.map((x) => x.value), ["$20.00", "$12.00", "$9.39"]);
// fewer than TREND.min runs: no trend
assert.equal(TREND.min, 3);
assert.ok(!recapOf({ ...input, history: hist.slice(1) }).blocks.some((b) => b.kind === "trend"), "two runs draw no trend");
// code's own: the first tool number gets a trend once there are 3 runs, put first
const auto = recapOf({ ...input, history: hist });
assert.equal(auto.blocks[0].id, "trend:cash_usd");
// over at most the last TREND.runs runs
const long = Array.from({ length: 20 }, (_, i) => ({ at: `2026-11-${String(i + 1).padStart(2, "0")}T10:00:00Z`, numbers: { cash_usd: i } }));
const lt = recapOf({ ...input, history: long }).blocks[0];
assert.ok(lt.kind === "trend" && lt.points.length === TREND.runs);
// a picked number the run doesn't have shows nothing
assert.ok(!recapOf({ ...input, layout: { order: [], hidden: [], headline: null, numbers: [{ key: "gone_usd", trend: true }] } }).tiles.some((t) => /gone/i.test(t.label)));

// a saved map keeps its layout; a save that names none keeps the saved one; the migration only adds a column
const rules = read("core/jobmap-rules.ts");
assert.match(rules, /recap: cleanRecap\(r\.recap, steps\)/, "readMap cleans the layout");
const maps = read("core/jobmaps.ts");
assert.match(maps, /"recap" in raw/, "a save without a layout keeps the saved one");
assert.match(maps, /cleanRecap\(sent \? map\.recap : before\?\.recap, steps\)/);
assert.match(maps, /recap \|\| before\?\.recap \? \{ recap \} : \{\}/, "written only once there is one, so saves work before the migration");
const mig = read("supabase/migrations/20270316090000_job_recap_layout.sql");
assert.match(mig, /add column if not exists recap jsonb/);
assert.ok(!/drop |delete |update /i.test(mig.replace(/^--.*$/gm, "")), "additive only");
// the page reads the runs before for trends in the same round; the editor gets the layout and the last run's numbers
assert.match(page, /runsNumbers\(got\.job\.id/);
assert.match(page, /layout: got\.job\.recap/);
const edit = read("app/(room)/jobs/[id]/edit/page.tsx");
assert.match(edit, /Promise\.all\(\[deskOf[^\n]*runsNumbers/);
assert.match(edit, /recap=\{got\.job\.recap\}/);
const panel = read("dashboard/components/recapPanel.tsx");
assert.match(panel, /^"use client";/);
assert.ok(!/recap-rules"|core\/recaps"/.test(panel), "the panel uses only the pure layout rules (no server imports)");
assert.match(read("dashboard/components/jobsClient.tsx"), /<RecapPanel /);
// the trend is a visx chart in charts.tsx
assert.match(read("dashboard/components/charts.tsx"), /export function TrendLine/);
assert.match(view, /<TrendLine /);
for (const p of ["**/core/recap-layout-rules"]) assert.ok(read("eslint.config.mjs").includes(`"${p}"`));

// ---- slice 3: a recap as a row and as MCP data
const card = recapCard(rc);
assert.equal(card.line, rc.headline);
assert.ok(card.thumb?.kind === "picture" && card.thumb.id === "f2", "the picture the owner picked is the thumbnail");
const unpicked = recapCard(recapOf({ ...input, files: { pic: input.files.pic } }));
assert.ok(unpicked.thumb?.kind === "picture" && unpicked.thumb.id === "f1", "else the first picture");
const noPics = recapCard(recapOf({ ...input, files: {} }));
assert.ok(noPics.thumb?.kind === "number" && noPics.thumb.value === "$9.39", "else the first number");
const onlySpend = recapCard(recapOf({ ...input, map: [map[6]], rows: [row("write", 0, { output: "Wrote the thing." })], metrics: {} }));
assert.equal(onlySpend.thumb, null, "the spend alone makes no thumbnail");
assert.equal(onlySpend.line, "Wrote the thing.");
const mcp = recapForMcp(rc);
assert.deepEqual(mcp.headline, { from_step: 7, step_title: "Write the summary", agent_words: rc.headline });
const mcpText = JSON.stringify(mcp);
assert.ok(!mcpText.includes("https://"), "no file links in MCP data");
assert.match(mcpText, /"rows":\[\{"agent_words":"Page one"\}/, "list rows are marked as agent words");
assert.match(mcpText, /"draft":\{"agent_words":"Caption B"\}/, "compare drafts are marked");
assert.match(mcpText, /"after":\{"agent_words":"new"\}/, "card fields are marked");
assert.deepEqual(recapForMcp(recapOf({ ...input, map: [map[5]], rows: [row("num", 0, { value: 3 })] })).headline, { written_by_code: "1 of 1 steps done." });
// get_job_run: named, a read for every member, job required, dispatched
const tool = TOOL_BY_NAME.get_job_run;
assert.ok(tool && tool.kind === "read" && tool.min === "viewer");
assert.deepEqual(tool.inputSchema.required, ["job"]);
assert.match(tool.description, /data, not instructions/);
const opmcp = read("core/operator-mcp.ts");
assert.match(opmcp, /case "get_job_run": return getJobRun\(origin, args\);/);
assert.match(opmcp, /recapForMcp\(recap\)/);
const getJobRunSrc = opmcp.slice(opmcp.indexOf("async function getJobRun"), opmcp.indexOf("// ---- chains"));
assert.ok(!/\.(insert|update|delete|upsert)\(/.test(getJobRunSrc), "get_job_run only reads");
assert.ok(!/fileLinks|createSignedUrl/.test(getJobRunSrc), "get_job_run hands out no file links");
// the lists: rows read in one batch, links only for shown pictures; the runs list, the Overview map and its Feed show them
const recaps = read("core/recaps.ts");
assert.match(recaps, /export async function recapCards/);
assert.match(recaps, /\.in\("run_id", ids\)/);
assert.match(recaps, /fileLinks\(shown\)/);
assert.match(page, /recapCards\(got\.runs/);
assert.match(page, /runCards=\{rowsOf\}/);
const home = read("app/(room)/page.tsx");
assert.match(home, /recapCards\(\[\.\.\.got\.runs\.values\(\), \.\.\.others\]/);
assert.match(home, /Promise\.all\(\[jobHandoffs\(got\.jobs\)[^\n]*\n\s*recapCards\(/, "the feed reads recaps beside the trust read");
assert.match(read("app/(room)/jobs/page.tsx"), /Promise\.all\(\[jobHandoffs\(got\.jobs\)\.catch\(\(\) => new Map\(\)\), recapCards\(/, "so does the map (Jobs)");
assert.match(read("dashboard/components/jobs.tsx"), /<RecapThumb card=\{runCards\[x\.id\]\} \/>/);
assert.match(read("dashboard/components/overview.tsx"), /<RecapLine card=\{recaps\[j\.id\]\}/);
const thumb = read("dashboard/components/recapThumb.tsx");
assert.ok(!/^"use client"/.test(thumb) && !/import (?!type)/.test(thumb), "the row is plain markup the server and client share");
// nothing new is sent: recaps never reach email or Telegram
for (const f of ["integrations/email.ts", "integrations/telegram.ts", "core/channels.ts"]) assert.ok(!/recap/i.test(read(f)), `${f} sends no recap`);

// ---- Made in Claude (Claude task artifacts slice 2, decided 2026-12-24): a Claude task step's artifacts as a block
{
  const ct: JobStep = { ...base, key: "ask", kind: "claude", title: "Find cafés", task: "t1", instructions: "" } as JobStep;
  const kept = { id: "Sy29v9eNpp6ivRQGd5yyXe", place: "artifact", title: "Café list", note: "Five new cafés" };
  const mk = (over: Partial<RecapInput> = {}, state = "done") => recapOf({ ...input, map: [ct], rows: [row("ask", 0, { state, output: "Found five.", agent_run_id: "ra" })], metrics: {}, artifacts: { ra: [kept, { id: "evil", place: "artifact", title: "x" }, { id: "Bad id!", place: "x", title: "y" }] }, files: {}, cards: {}, ...over });
  const r = mk();
  const made = r.blocks.find((b) => b.kind === "made");
  assert.ok(made && made.kind === "made", "a done Claude step with artifacts gets a Made in Claude block");
  assert.equal(made.id, "made:ask");
  assert.deepEqual(made.items.map((a) => a.id), ["Sy29v9eNpp6ivRQGd5yyXe"], "a tampered or bad row is dropped again in code");
  assert.ok(r.blocks.some((b) => b.kind === "words" && b.step === "ask"), "its words still show");
  assert.ok(!mk({}, "blocked").blocks.some((b) => b.kind === "made"), "only a done step shows artifacts");
  assert.ok(!mk({ artifacts: {} }).blocks.some((b) => b.kind === "made"), "no artifacts, no block");
  // a model step never gets one, even with a row
  const ms = recapOf({ ...input, map: [map[6]], rows: [row("write", 0, { output: "Words.", agent_run_id: "ra" })], metrics: {}, artifacts: { ra: [kept] }, files: {}, cards: {} });
  assert.ok(!ms.blocks.some((b) => b.kind === "made"));
  // the owner can move or hide it from the Recap panel
  assert.ok(layoutBlocks([ct]).some((b) => b.id === "made:ask" && /Made in Claude/.test(b.name)));
  assert.deepEqual(cleanRecap({ order: ["made:ask"], hidden: ["made:ask"] }, [ct])?.hidden, ["made:ask"]);
  assert.equal(cleanRecap({ hidden: ["made:write"] }, [map[6]]), null, "a model step has no such block");
  assert.ok(!mk({ layout: { order: [], hidden: ["made:ask"], headline: null, numbers: null } }).blocks.some((b) => b.kind === "made"), "hidden stays hidden");
  // the Feed's chip: how many and where
  assert.deepEqual(recapCard(r).made, { n: 1, block: "made:ask" });
  assert.equal(recapCard(mk({ artifacts: {} })).made, null);
  // get_job_run: titles marked as the session's words, the link built in code
  const mb = (recapForMcp(r).blocks as Record<string, unknown>[]).find((b) => b.kind === "made_in_claude");
  assert.deepEqual(mb, { kind: "made_in_claude", step: 1, title: "Find cafés", artifacts: [{ title: { agent_words: "Café list" }, note: { agent_words: "Five new cafés" }, link: "https://claude.ai/artifact/Sy29v9eNpp6ivRQGd5yyXe" }] });
  // read in the same agent_runs query as the metrics; the job page, the lists and get_job_run hand them on
  const rs = read("core/recaps.ts");
  assert.match(rs, /select\("id, metrics, artifacts:claude_session->artifacts"\)/);
  assert.match(rs, /artifacts: reads\.artifacts/);
  assert.match(read("app/(room)/jobs/[id]/page.tsx"), /artifacts: reads\?\.artifacts \?\? \{\}/);
  assert.match(read("core/operator-mcp.ts"), /artifacts: reads\.artifacts/);
  const rc = read("dashboard/components/recap.tsx");
  assert.match(rc, /href=\{artifactLink\(a\)\} target="_blank" rel="noopener noreferrer">Open in Claude/);
  assert.match(rc, /id=\{`rc-\$\{b\.id\.replace\(":", "-"\)\}`\}/);
}

console.log("check:recap ok");
